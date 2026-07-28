import { useCallback, useLayoutEffect, useRef, useState } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function TruncatedText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const textRef = useRef<HTMLSpanElement>(null);
  const [truncated, setTruncated] = useState(false);

  const measure = useCallback(() => {
    const element = textRef.current;
    if (!element) return;
    setTruncated(element.scrollWidth > element.clientWidth);
  }, []);

  useLayoutEffect(() => {
    measure();
    const element = textRef.current;
    if (!element) return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure, text]);

  return (
    <Tooltip disabled={!truncated}>
      <TooltipTrigger
        render={
          <span
            ref={textRef}
            data-truncated={truncated || undefined}
            className={cn("block truncate", className)}
          />
        }
      >
        {text}
      </TooltipTrigger>
      <TooltipContent className="max-w-96 break-words whitespace-normal leading-5">
        {text}
      </TooltipContent>
    </Tooltip>
  );
}
