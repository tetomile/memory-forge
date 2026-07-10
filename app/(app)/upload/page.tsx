import { AppShell } from "@/components/layout/AppShell";
import { UploadForm } from "@/components/upload/UploadForm";

export default function UploadPage() {
  return (
    <AppShell eyebrow="Source material" title="PDFを追加">
      <div className="mx-auto max-w-3xl"><UploadForm /></div>
    </AppShell>
  );
}
