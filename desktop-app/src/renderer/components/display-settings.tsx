import { useEffect, useState } from "react";
import { Check, Type } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type DisplayScale = "compact" | "comfortable" | "large";

const storageKey = "hcp-crosswalk-display-scale";
const displayOptions: Array<{
  value: DisplayScale;
  label: string;
  description: string;
}> = [
  {
    value: "compact",
    label: "Compact",
    description: "95% · More table rows on laptop screens",
  },
  {
    value: "comfortable",
    label: "Comfortable",
    description: "105% · Recommended default",
  },
  {
    value: "large",
    label: "Large",
    description: "115% · Large or high-resolution monitors",
  },
];

function isDisplayScale(value: string | null): value is DisplayScale {
  return displayOptions.some((option) => option.value === value);
}

function applyDisplayScale(value: DisplayScale) {
  document.documentElement.dataset.displayScale = value;
}

export function DisplaySettings() {
  const [scale, setScale] = useState<DisplayScale>("comfortable");

  useEffect(() => {
    const stored = window.localStorage.getItem(storageKey);
    const initial = isDisplayScale(stored) ? stored : "comfortable";
    setScale(initial);
    applyDisplayScale(initial);
  }, []);

  const selectScale = (value: DisplayScale) => {
    setScale(value);
    applyDisplayScale(value);
    window.localStorage.setItem(storageKey, value);
  };

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="relative"
            aria-label="Display settings"
            title="Display settings"
          />
        }
      >
        <Type />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <p className="text-sm font-semibold">Text and interface size</p>
        <p className="mt-1 text-xs leading-5 text-foreground/75">
          This preference is saved on this computer and does not affect project
          data or exports.
        </p>
        <div
          className="mt-3 space-y-1"
          role="radiogroup"
          aria-label="Display size"
        >
          {displayOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={scale === option.value}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors",
                scale === option.value
                  ? "border-primary bg-primary/10"
                  : "border-transparent hover:bg-muted",
              )}
              onClick={() => selectScale(option.value)}
            >
              <span className="grid size-5 shrink-0 place-items-center rounded-full border border-foreground/30">
                {scale === option.value && <Check className="size-3.5" />}
              </span>
              <span>
                <span className="block text-sm font-medium">
                  {option.label}
                </span>
                <span className="block text-xs text-foreground/70">
                  {option.description}
                </span>
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
