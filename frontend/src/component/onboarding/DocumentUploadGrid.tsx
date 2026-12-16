import type { DocumentState, DocumentStatus } from '../../services/onboarding.service';
import type { DocType, OnboardingDocument } from '../../types/types';
import DocumentUploadCard from './DocumentUploadCard';

interface DocumentUploadGridProps {
  documents: readonly OnboardingDocument[];
  disabled: boolean;
  /** Server upload state per document type (GET /documents/me). */
  states: Partial<Record<DocType, DocumentState>>;
  onUploaded: (type: DocType, status: DocumentStatus) => void;
}

export default function DocumentUploadGrid({
  documents,
  disabled,
  states,
  onUploaded,
}: DocumentUploadGridProps) {
  return (
    // <div className="flex grid-cols-1 gap-6 @min-[640px]:grid-cols-2 @min-[1000px]:grid-cols-4">
    <div className="flex flex-col gap-10 lg:flex-row">
      {documents.map((doc) => (
        <DocumentUploadCard
          key={doc.type}
          document={doc}
          state={states[doc.type]}
          disabled={disabled}
          onUploaded={onUploaded}
        />
      ))}
    </div>
  );
}
