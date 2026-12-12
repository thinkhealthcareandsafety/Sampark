"use client";
import { AppShell } from "@/components/app-shell";
import { AuthGate } from "@/components/auth-gate";
import { DataProvider } from "@/components/data-provider";
import { DialogProvider } from "@/components/dialogs";
import { RouterProvider, useRouter } from "@/components/router";
import Dashboard from "@/views/dashboard";
import FollowUpsPage from "@/views/followups";
import ImportPage from "@/views/import";
import LeadsPage from "@/views/leads";
import PipelinePage from "@/views/pipeline";
import PreferencesPage from "@/views/preferences";
import ScanPage from "@/views/scan";
import TemplatesPage from "@/views/templates";

const PAGES = {
  dashboard: Dashboard,
  scan: ScanPage,
  import: ImportPage,
  pipeline: PipelinePage,
  leads: LeadsPage,
  followups: FollowUpsPage,
  templates: TemplatesPage,
  preferences: PreferencesPage,
};

function CurrentView() {
  const { view } = useRouter();
  const Page = PAGES[view];
  return <div key={view} className="animate-fade-in"><Page /></div>;
}

export default function Home() {
  return (
    <AuthGate>
      {(account) => (
        <RouterProvider>
          <DataProvider key={account?.email ?? "device"} account={account}>
            <DialogProvider>
              <AppShell>
                <CurrentView />
              </AppShell>
            </DialogProvider>
          </DataProvider>
        </RouterProvider>
      )}
    </AuthGate>
  );
}
