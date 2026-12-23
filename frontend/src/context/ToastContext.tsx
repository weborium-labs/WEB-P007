import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface Toast {
    id: string;
    message: string;
    title?: string;
    type: ToastType;
    duration?: number;
}

interface ToastContextValue {
    addToast: (message: string, type?: ToastType, duration?: number, title?: string) => void;
    removeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

// Exact colors and icon paths from the Figma export
const TYPE_STYLES: Record<
    ToastType,
    { bg: string; tile: string; title: string; iconColor: string; iconPath: string }
> = {
    info: {
        bg: 'bg-[#EFF8FF] dark:bg-[#0f1b33]',
        tile: 'bg-[#B2DDFF]',
        title: 'Neutral',
        iconColor: '#2E90FA',
        iconPath:
            'M12 16V12M12 8H12.01M22 12C22 17.5228 17.5228 22 12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12Z',
    },
    success: {
        bg: 'bg-[#ECFDF3] dark:bg-[#0f2a1e]',
        tile: 'bg-[#ABEFC6]',
        title: 'Success',
        iconColor: '#12B76A',
        iconPath: 'M18 6L7 17L2 12M22 10L14.5 17.5L13 16',
    },
    warning: {
        bg: 'bg-[#FFFAEB] dark:bg-[#33240c]',
        tile: 'bg-[#FEDF89]',
        title: 'Warning',
        iconColor: '#F79009',
        iconPath:
            'M12 9V13M12 17H12.01M21.7299 18.0002L13.7299 4.00022C13.5555 3.69243 13.3025 3.43641 12.9969 3.25829C12.6912 3.08017 12.3437 2.98633 11.9899 2.98633C11.6361 2.98633 11.2887 3.08017 10.983 3.25829C10.6773 3.43641 10.4244 3.69243 10.2499 4.00022L2.24993 18.0002C2.07361 18.3056 1.98116 18.6521 1.98194 19.0047C1.98272 19.3573 2.07671 19.7035 2.25438 20.008C2.43204 20.3126 2.68708 20.5648 2.99362 20.7391C3.30017 20.9133 3.64734 21.0034 3.99993 21.0002H19.9999C20.3508 20.9999 20.6955 20.9072 20.9992 20.7315C21.303 20.5558 21.5551 20.3033 21.7304 19.9993C21.9057 19.6954 21.998 19.3506 21.9979 18.9997C21.9978 18.6488 21.9054 18.3041 21.7299 18.0002Z',
    },
    error: {
        bg: 'bg-[#FEF3F2] dark:bg-[#33151a]',
        tile: 'bg-[#FECDCA]',
        title: 'Error',
        iconColor: '#F04438',
        iconPath:
            'M12 8V12M12 16H12.01M22 12C22 17.5228 17.5228 22 12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12Z',
    },
};

const ToastIcon: React.FC<{ type: ToastType }> = ({ type }) => (
    <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-6 w-6 shrink-0"
        aria-hidden="true"
    >
        <path
            d={TYPE_STYLES[type].iconPath}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            stroke={TYPE_STYLES[type].iconColor}
        />
    </svg>
);

const CloseIcon: React.FC = () => (
    <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-6 w-6 shrink-0"
        aria-hidden="true"
    >
        <path
            d="M18 6L6 18M6 6L18 18"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            stroke="#98A2B3"
        />
    </svg>
);

interface ToastItemProps {
    toast: Toast;
    removeToast: (id: string) => void;
}

const ToastItem: React.FC<ToastItemProps> = ({ toast, removeToast }) => {
    const [visible, setVisible] = useState(false);
    const styles = TYPE_STYLES[toast.type];

    useEffect(() => {
        const frame = requestAnimationFrame(() => setVisible(true));
        return () => cancelAnimationFrame(frame);
    }, []);

    return (
        <div
            role={toast.type === 'error' || toast.type === 'warning' ? 'alert' : 'status'}
            className={`pointer-events-auto flex w-full min-w-0 items-start justify-between gap-8 rounded-2xl p-2.5 font-['Inter',sans-serif] shadow-[0_4px_12px_rgba(16,24,40,0.08)] transition-all duration-300 ease-out sm:w-fit sm:min-w-[320px] ${styles.bg} ${visible ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0'
                }`}
        >
            <div className="flex min-w-0 items-center gap-3">
                <div className={`flex shrink-0 items-center rounded-xl p-2 ${styles.tile}`}>
                    <ToastIcon type={toast.type} />
                </div>
                <div className="flex min-w-0 flex-col items-start gap-1">
                    <p className="text-sm font-medium leading-5 text-[#101828] dark:text-[#e9eef9]">
                        {toast.title ?? `${styles.title} Toast`}
                    </p>
                    <p className="break-words text-xs leading-4 text-[#101828] dark:text-[#e9eef9]">{toast.message}</p>
                </div>
            </div>
            <button
                type="button"
                onClick={() => removeToast(toast.id)}
                aria-label="Close notification"
                className="flex shrink-0 items-center rounded-lg p-2 transition-colors hover:bg-black/5 dark:hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#98A2B3] dark:focus-visible:ring-[#78859b]"
            >
                <CloseIcon />
            </button>
        </div>
    );
};

interface ToastContainerProps {
    toasts: Toast[];
    removeToast: (id: string) => void;
}

const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, removeToast }) => (
    <div
        aria-live="polite"
        className="pointer-events-none fixed left-1/2 top-4 z-50 flex w-full max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-center gap-3 sm:max-w-md"
    >
        {toasts.map((toast) => (
            <ToastItem key={toast.id} toast={toast} removeToast={removeToast} />
        ))}
    </div>
);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [toasts, setToasts] = useState<Toast[]>([]);

    const removeToast = useCallback((id: string) => {
        setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, []);

    const addToast = useCallback(
        (message: string, type: ToastType = 'info', duration = 3000, title?: string) => {
            const id = crypto.randomUUID();
            setToasts((prev) => [...prev, { id, message, title, type, duration }]);

            if (duration > 0) {
                setTimeout(() => {
                    removeToast(id);
                }, duration);
            }
        },
        [removeToast]
    );

    return (
        <ToastContext.Provider value={{ addToast, removeToast }}>
            {children}
            {typeof document !== 'undefined' &&
                createPortal(
                    <ToastContainer toasts={toasts} removeToast={removeToast} />,
                    document.body
                )}
        </ToastContext.Provider>
    );
};

export const useToast = () => {
    const context = useContext(ToastContext);
    if (!context) {
        throw new Error('useToast must be used within a ToastProvider');
    }
    return context;
};