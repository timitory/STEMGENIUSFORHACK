-- Migration: Classroom Timing Persistence, Server Clock Sync & Participant Media Permissions
-- Timestamp: 20261201000001

-- 1. Add scheduled_end and participant media control columns to virtual_classes
ALTER TABLE public.virtual_classes
  ADD COLUMN IF NOT EXISTS scheduled_end TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS allow_participant_screen_share BOOLEAN DEFAULT true,
  ADD COLUMN IF NOT EXISTS muted_participant_ids UUID[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS blocked_screen_share_ids UUID[] DEFAULT '{}';

-- Backfill scheduled_end for existing virtual classes
UPDATE public.virtual_classes
SET scheduled_end = scheduled_start + (COALESCE(duration_minutes, 90) || ' minutes')::interval
WHERE scheduled_end IS NULL;

-- Trigger to automatically populate scheduled_end on insert when omitted
CREATE OR REPLACE FUNCTION public.set_virtual_class_scheduled_end()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.scheduled_end IS NULL THEN
    NEW.scheduled_end := NEW.scheduled_start + (COALESCE(NEW.duration_minutes, 90) || ' minutes')::interval;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_set_virtual_class_scheduled_end
  BEFORE INSERT ON public.virtual_classes
  FOR EACH ROW
  EXECUTE FUNCTION public.set_virtual_class_scheduled_end();

-- 2. Authoritative server time RPC for clock-skew-resistant classroom countdowns
CREATE OR REPLACE FUNCTION public.get_server_time()
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT now();
$$;

GRANT EXECUTE ON FUNCTION public.get_server_time() TO anon, authenticated;

-- 3. Ensure realtime publication tracks tutor_bookings and virtual_classes updates
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'virtual_classes'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.virtual_classes;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'tutor_bookings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tutor_bookings;
  END IF;
END $$;
