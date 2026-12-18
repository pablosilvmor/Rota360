import React, { useEffect, useState } from 'react';
import { PrivateValue } from '../contexts/PrivacyContext';
import { getDocumentationStatusInfo } from '../lib/documentationStatus';
import {
  DriveCrlvFile,
  getDrivePreviewUrl,
  getDriveProxyFileUrl,
  getDriveViewUrl,
} from '../lib/crlvUtils';

interface CrlvPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  file: DriveCrlvFile | null;
  vehicle?: any | null;
}

export function CrlvPreviewModal({
  isOpen,
  onClose,
  file,
  vehicle,
}: CrlvPreviewModalProps) {
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !file) return null;

  const docInfo = vehicle ? getDocumentationStatusInfo(vehicle) : null;
  const downloadFilename = vehicle?.plate
    ? `CRLV_${String(vehicle.plate).replace(/[^A-Za-z0-9-]/g, '')}.pdf`
    : file.name;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const url = getDriveProxyFileUrl(file.id, {
        download: true,
        filename: downloadFilename,
      });
      const res = await fetch(url);
      if (!res.ok) {
        window.open(getDriveViewUrl(file.id), '_blank', 'noopener,noreferrer');
        return;
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = downloadFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch {
      window.open(getDriveViewUrl(file.id), '_blank', 'noopener,noreferrer');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[3200] flex items-center justify-center p-3 sm:p-6 bg-black/65 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[88vh] bg-surface-container-lowest border border-outline-variant rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Visualizador de CRLV"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-outline-variant bg-surface-container-low flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[22px]">picture_as_pdf</span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-on-surface truncate">
                  {vehicle ? (
                    <>
                      CRLV · <PrivateValue value={vehicle.plate} />
                    </>
                  ) : (
                    file.name
                  )}
                </h3>
                {docInfo && (
                  <span
                    className={`px-2 py-0.5 text-[10px] font-bold rounded-full border ${
                      docInfo.state === 'valid'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : docInfo.state === 'expired'
                          ? 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30'
                          : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    }`}
                  >
                    {docInfo.yearLabel} · {docInfo.shortLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-on-surface-variant truncate">
                {vehicle ? `${vehicle.brand || ''} ${vehicle.model || ''} · ` : ''}
                Arquivo: {file.name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="px-3.5 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-bold hover:opacity-90 transition-opacity flex items-center gap-1.5 shadow-sm disabled:opacity-50"
            >
              <span className={`material-symbols-outlined text-[16px] ${downloading ? 'animate-spin' : ''}`}>
                {downloading ? 'progress_activity' : 'download'}
              </span>
              {downloading ? 'Baixando...' : 'Baixar PDF'}
            </button>

            <a
              href={getDriveViewUrl(file.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface text-xs font-semibold hover:bg-surface-container transition-colors flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[16px]">open_in_new</span>
              Abrir no Drive
            </a>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-on-surface-variant hover:text-error hover:bg-surface-container transition-colors"
              title="Fechar (ESC)"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
        </div>

        {/* PDF Viewer */}
        <div className="flex-1 bg-slate-900/5 dark:bg-black/40 relative">
          <iframe
            key={file.id}
            src={getDrivePreviewUrl(file.id)}
            title={`CRLV ${file.name}`}
            className="w-full h-full border-0"
            allow="autoplay"
          />
        </div>
      </div>
    </div>
  );
}
