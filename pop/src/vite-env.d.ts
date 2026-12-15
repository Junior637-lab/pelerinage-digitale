/// <reference types="vite/client" />

declare global {
  interface Window {
    PELERINAGE_SUPABASE_CONFIG?: {
      url: string;
      publishableKey: string;
      appUrl?: string;
    };
  }
}

export {};
