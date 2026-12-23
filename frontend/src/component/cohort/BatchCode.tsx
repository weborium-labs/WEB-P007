import { Copy } from 'lucide-react';

import { useToast } from '../../context/ToastContext';

export default function BatchCode({ code }: { code: string }) {
    const { addToast } = useToast();

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(code);
            addToast(`Code ${code} copied.`, 'success', undefined, 'Copied');
        } catch {
            addToast('Could not copy. Select the code manually.', 'error', 5000, 'Copy failed');
        }
    };

    return (
        <button
            type="button"
            onClick={() => void copy()}
            aria-label={`Copy batch code ${code}`}
            className="flex h-8 items-center gap-2 rounded-lg bg-grey-50 px-3 text-sm"
        >
            Code: <span className="select-all font-mono font-semibold">{code}</span>
            <Copy className="size-4" />
        </button>
    );
}