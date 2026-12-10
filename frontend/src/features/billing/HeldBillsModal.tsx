import { Clock, Play, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import type { HeldBill } from '@/lib/types/domain';
import { formatDateTime } from '@/lib/utils';

interface HeldBillsModalProps {
  open: boolean;
  onClose: () => void;
  heldBills: HeldBill[];
  onResume: (held: HeldBill) => void;
  onDelete: (id: string) => void;
}

export function HeldBillsModal({
  open,
  onClose,
  heldBills,
  onResume,
  onDelete,
}: HeldBillsModalProps) {
  return (
    <Modal open={open} onClose={onClose} title="Held Bills" description="Resume a paused bill">
      {heldBills.length === 0 ? (
        <div className="py-8 text-center text-sm text-muted-foreground">
          No held bills right now. Press <kbd className="px-1.5 py-0.5 border rounded">F8</kbd> to
          hold the current cart.
        </div>
      ) : (
        <div className="space-y-2">
          {heldBills.map((h) => (
            <div
              key={h.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 bg-muted/30"
            >
              <div className="min-w-0">
                <p className="font-medium text-sm truncate">{h.label}</p>
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {formatDateTime(h.heldAt)} · {h.cart.items.length} item(s)
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  size="sm"
                  onClick={() => {
                    onResume(h);
                    onClose();
                  }}
                >
                  <Play className="h-3.5 w-3.5" />
                  Resume
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-destructive"
                  onClick={() => onDelete(h.id)}
                  aria-label="Delete held bill"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
