-- Fix books_product_type_check constraint to permit all modern multi-vendor Marketplace product types
ALTER TABLE public.books DROP CONSTRAINT IF EXISTS books_product_type_check;
ALTER TABLE public.books ADD CONSTRAINT books_product_type_check CHECK (
  product_type = ANY (
    ARRAY[
      'physical',
      'digital',
      'book',
      'video',
      'audio',
      'course',
      'service',
      'appointment',
      'subscription',
      'bundle',
      'academic_material'
    ]::text[]
  )
);
