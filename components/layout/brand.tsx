import { ScrollText } from "lucide-react";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-white text-primary shadow-card", className)}
    >
      <ScrollText className="size-5" />
    </span>
  );
}
