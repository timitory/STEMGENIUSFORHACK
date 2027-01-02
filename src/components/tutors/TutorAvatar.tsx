import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

interface TutorAvatarProps {
  name?: string | null;
  avatarUrl?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  verified?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<TutorAvatarProps["size"]>, string> = {
  sm: "w-10 h-10 text-sm rounded-xl",
  md: "w-14 h-14 text-lg rounded-2xl",
  lg: "w-16 h-16 sm:w-20 sm:h-20 text-xl sm:text-2xl rounded-2xl",
  xl: "w-20 h-20 sm:w-24 sm:h-24 text-2xl sm:text-3xl rounded-2xl",
};

const BADGE_CLASSES: Record<NonNullable<TutorAvatarProps["size"]>, string> = {
  sm: "w-4 h-4 -bottom-1 -right-1",
  md: "w-5 h-5 -bottom-1 -right-1",
  lg: "w-6 h-6 -bottom-1.5 -right-1.5",
  xl: "w-6 h-6 -bottom-1.5 -right-1.5",
};

export function TutorAvatar({
  name,
  avatarUrl,
  size = "lg",
  verified = false,
  className,
}: TutorAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const cleanName = (name || "Tutor").trim();
  const initials = cleanName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("") || "T";

  const showImage = Boolean(avatarUrl && avatarUrl.trim() && !imgFailed);

  return (
    <div className={cn("relative inline-flex shrink-0", className)}>
      <div
        className={cn(
          "overflow-hidden border-2 border-primary/40 bg-gradient-to-br from-primary/25 via-primary/10 to-accent/20 flex items-center justify-center font-extrabold text-primary shadow-md ring-2 ring-primary/10",
          SIZE_CLASSES[size]
        )}
      >
        {showImage ? (
          <img
            src={avatarUrl!}
            alt={`${cleanName} profile`}
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
            loading="lazy"
          />
        ) : (
          <span aria-label={cleanName}>{initials}</span>
        )}
      </div>

      {verified && (
        <span
          title="Verified Educator"
          className={cn(
            "absolute rounded-full bg-background border border-primary/40 flex items-center justify-center shadow-sm",
            BADGE_CLASSES[size]
          )}
        >
          <ShieldCheck className="w-3.5 h-3.5 text-primary" />
        </span>
      )}
    </div>
  );
}
