// /components/Header.tsx
import { Button } from '@renderer/components/ui/button';
import { ChevronLeft, FileText } from 'lucide-react';
interface HeaderProps {
  title: string;
  onBack: () => void;
  docUrl?: string;
  children?: React.ReactNode;
}

export function NavHeader({ title, onBack, docUrl, children }: HeaderProps) {
  return (
    <div className="pl-5 pr-6 py-3 flex items-center gap-2 draggable-area bg-card/70 backdrop-blur border-b border-border/60 shadow-[0_6px_20px_rgba(20,43,78,0.08)]">
      <Button
        variant="ghost"
        size="sm"
        className="!pl-0"
        style={{ '-webkit-app-region': 'no-drag' }}
        onClick={onBack}
      >
        <ChevronLeft strokeWidth={2} className="!h-5 !w-5" />
        <span className="font-semibold font-display tracking-[0.12em]">
          {title}
        </span>
      </Button>

      <div className="flex-1 flex justify-end gap-2">{children}</div>

      {!!docUrl && (
        <Button
          variant="outline"
          className="size-8"
          size="sm"
          style={{ '-webkit-app-region': 'no-drag' }}
          onClick={() => window.open(docUrl, '_blank')}
        >
          <FileText strokeWidth={2} />
        </Button>
      )}
    </div>
  );
}
