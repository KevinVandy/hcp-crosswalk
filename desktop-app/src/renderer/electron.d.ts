import type { DesktopApi } from "../shared/ipc";

declare global {
  interface Window {
    hcpCrosswalk: DesktopApi;
  }
}

export {};
