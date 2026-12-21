interface PageHeadingProps {
    name: string;
}

export default function PageHeading({ name }: PageHeadingProps) {
    return (
        <div className="flex min-w-0 flex-col items-start gap-1.5">
            <h1 className="break-words text-[40px] font-bold leading-[48px] text-ink">{name}</h1>
        </div>
    );
}
