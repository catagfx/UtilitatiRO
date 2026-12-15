import { MessageCircle } from 'lucide-react';
import { cn } from '../utils/cn';
import { buildWhatsAppUrl } from '../utils/share';

interface WhatsAppButtonProps {
  message: string;
  label?: string;
  variant?: 'solid' | 'outline';
  className?: string;
}

export function WhatsAppButton({
  message,
  label = 'Trimite pe WhatsApp',
  variant = 'outline',
  className,
}: WhatsAppButtonProps) {
  return (
    <a
      href={buildWhatsAppUrl(message)}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        'inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2.5 rounded-lg text-sm font-semibold transition-colors duration-150',
        variant === 'solid'
          ? 'bg-whatsapp text-white hover:bg-whatsapp-hover'
          : 'bg-surface border border-border text-ink hover:bg-surface-subtle hover:border-border-strong',
        className,
      )}
    >
      <MessageCircle className="size-4 text-whatsapp shrink-0" aria-hidden="true" />
      <span className={variant === 'solid' ? 'text-white' : undefined}>{label}</span>
    </a>
  );
}
