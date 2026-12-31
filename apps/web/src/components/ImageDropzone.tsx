import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { AlertCircle, ImagePlus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

interface ImageDropzoneProps {
  id?: string;
  label: string;
  hint: string;
  maxMb: number;
  file: File | null;
  existingUrl?: string | null;
  onFileSelect: (file: File | null) => void;
  onRemoveExisting?: () => void;
  aspectClass?: string;
}

export function ImageDropzone({
  id,
  label,
  hint,
  maxMb,
  file,
  existingUrl,
  onFileSelect,
  onRemoveExisting,
  aspectClass = 'h-24',
}: ImageDropzoneProps) {
  const { t } = useTranslation();
  const autoId = useId();
  const inputId = id ?? autoId;
  const inputRef = useRef<HTMLInputElement>(null);
  const dragCounter = useRef(0);

  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const activeUrl = previewUrl ?? existingUrl ?? null;

  function validateAndPick(candidate: File | null) {
    setError(null);
    if (!candidate) {
      onFileSelect(null);
      return;
    }
    if (!ALLOWED_TYPES.has(candidate.type)) {
      setError(t('branding.invalidImageType'));
      return;
    }
    if (candidate.size > maxMb * 1024 * 1024) {
      setError(t('branding.imageTooLarge', { maxMb }));
      return;
    }
    onFileSelect(candidate);
  }

  function handleDragEnter(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current += 1;
    setIsDragging(true);
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setIsDragging(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current = 0;
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0] ?? null;
    validateAndPick(dropped);
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={inputId} className="text-sm font-semibold text-[#151A33]">
          {label}
        </label>
        <span className="text-xs text-[#626C8C]">{hint}</span>
      </div>

      <div
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative rounded-xl border-2 border-dashed p-3 transition-colors ${
          isDragging
            ? 'border-[#5B3FD6] bg-[#ECE9FF]'
            : 'border-[#D5DBEC] bg-[#F5F5FC] hover:border-[#5B3FD6]/60'
        }`}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          onChange={(e) => {
            validateAndPick(e.target.files?.[0] ?? null);
            e.target.value = '';
          }}
        />

        {activeUrl ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <img
                src={activeUrl}
                alt={label}
                className={`${aspectClass} w-auto max-w-[160px] rounded-lg border border-[#D5DBEC] bg-white object-contain`}
              />
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-[#151A33]">
                  {file ? file.name : t('branding.currentImage')}
                </div>
                {file ? (
                  <div className="text-xs text-[#626C8C]">
                    {(file.size / 1024).toFixed(0)} KB
                  </div>
                ) : null}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="rounded-lg border border-[#D5DBEC] bg-white px-2.5 py-1 text-xs font-semibold text-[#151A33] hover:bg-[#ECE9FF]"
              >
                {t('branding.replaceBtn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  if (file) {
                    onFileSelect(null);
                  } else if (onRemoveExisting) {
                    onRemoveExisting();
                  }
                }}
                aria-label={`${t('branding.removeBtn')} ${label}`}
                className="inline-flex items-center gap-1 rounded-lg border border-[#C2272E]/30 bg-[#FDECEC] px-2.5 py-1 text-xs font-semibold text-[#8F1D1D] hover:bg-[#FCD8D8]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('branding.removeBtn')}</span>
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center gap-1.5 py-3 text-center"
          >
            <ImagePlus className="h-6 w-6 text-[#5B3FD6]" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#151A33]">
              {isDragging ? t('branding.dropActive') : t('branding.dropIdle')}
            </span>
            <span className="text-[11px] text-[#626C8C]">
              {t('branding.allowedFormats', { maxMb })}
            </span>
          </button>
        )}
      </div>

      {error ? (
        <div
          className="flex items-center gap-1.5 text-xs font-medium text-[#8F1D1D]"
          role="alert"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}
