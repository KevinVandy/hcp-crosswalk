import { useEffect, useState } from "react";
import { LoaderCircle, RotateCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { DesktopUpdateState } from "@shared/ipc";

export function DesktopUpdateButton() {
  const [state, setState] = useState<DesktopUpdateState>();

  useEffect(() => {
    let mounted = true;
    void window.hcpCrosswalk.getUpdateState().then((nextState) => {
      if (mounted) setState(nextState);
    });
    const removeListener = window.hcpCrosswalk.onUpdateState(setState);
    return () => {
      mounted = false;
      removeListener();
    };
  }, []);

  if (state?.status !== "downloading" && state?.status !== "downloaded") {
    return null;
  }

  if (state.status === "downloading") {
    return (
      <Tooltip>
        <TooltipTrigger
          render={<Button type="button" variant="outline" size="sm" disabled />}
        >
          <LoaderCircle className="animate-spin" />
          Downloading update
        </TooltipTrigger>
        <TooltipContent className="max-w-72 text-pretty leading-5">
          A newer stable HCP Crosswalk release is downloading in the background.
          The button will offer to restart when the update is ready.
        </TooltipContent>
      </Tooltip>
    );
  }

  const restart = async () => {
    const confirmed = window.confirm(
      "Restart HCP Crosswalk now to install the downloaded update?",
    );
    if (!confirmed) return;
    try {
      const result = await window.hcpCrosswalk.restartToUpdate();
      if (!result.accepted) {
        setState(result.state);
        toast.error("The downloaded update is no longer ready to install.");
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "HCP Crosswalk could not restart to install the update.",
      );
    }
  };

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button type="button" size="sm" onClick={() => void restart()} />
        }
      >
        <RotateCw />
        Restart to update
      </TooltipTrigger>
      <TooltipContent className="max-w-72 text-pretty leading-5">
        {state.releaseName
          ? `${state.releaseName} has been downloaded. Restarting closes HCP Crosswalk and installs it.`
          : "A newer stable release has been downloaded. Restarting closes HCP Crosswalk and installs it."}
      </TooltipContent>
    </Tooltip>
  );
}
