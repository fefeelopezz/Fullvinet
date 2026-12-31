import { Sidebar } from "./sidebar";

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Sidebar />
      <div className="min-w-0 flex-1 max-md:pb-[calc(4rem+env(safe-area-inset-bottom))]">{children}</div>
    </div>
  );
}
