import type { ChangeEvent, KeyboardEvent } from 'react';

interface BatchCodeInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  disabled?: boolean;
  invalid?: boolean;
}

export default function BatchCodeInput({
  value,
  onChange,
  onSubmit,
  disabled = false,
  invalid = false,
}: BatchCodeInputProps) {
  const handleChange = (e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value.toUpperCase());

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') onSubmit?.();
  };

  return (
    <input
      type="text"
      value={value}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      disabled={disabled}
      maxLength={40}
      spellCheck={false}
      autoComplete="off"
      autoCapitalize="characters"
      aria-label="Batch code"
      aria-invalid={invalid || undefined}
      placeholder="Enter batch code eg. IISPPR-73C5CDD7"
      className={`h-14 w-full max-w-[380px] rounded-xl border-2 bg-surface px-4 font-inter text-base text-ink outline-none placeholder:text-ink-400 disabled:cursor-not-allowed disabled:border-line disabled:opacity-60 md:max-w-none md:px-5 md:font-medium md:tracking-wider md:placeholder:font-normal md:placeholder:tracking-normal md:focus:shadow-[0_0_0_4px_rgba(0,0,0,0.04)] dark:md:focus:shadow-[0_0_0_4px_rgba(255,255,255,0.10)] ${invalid ? 'border-red-500 dark:border-[#f97066]' : 'border-brand'
        }`}
    />
  );
}