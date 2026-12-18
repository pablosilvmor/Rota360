import React, { useState, useMemo, useEffect } from 'react';
import { motion } from 'framer-motion';
import { useSearchParams, useNavigate } from 'react-router';
import JSZip from 'jszip';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { PrivateValue } from '../contexts/PrivacyContext';
import { useCrlvDocuments } from '../hooks/useCrlvDocuments';
import { CrlvPreviewModal } from '../components/CrlvPreviewModal';
import { getDocumentationStatusInfo } from '../lib/documentationStatus';
import {
  DriveCrlvFile,
  getDriveProxyFileUrl,
  getDriveViewUrl,
  normalizePlate,
} from '../lib/crlvUtils';

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.08 } },
};

const itemVariants = {
  hidden: { y: 16, opacity: 0 },
  visible: {
    y: 0,
    opacity: 1,
    transition: { type: 'spring' as const, stiffness: 300, damping: 24 },
  },
};

function GoogleDriveIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 87.3 78" className={className} aria-hidden="true">
      <path d="M6.6 66.85l3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3L27.5 53H0c0 1.55.4 3.1 1.2 4.5z" fill="#0066da" />
      <path d="M43.65 25L29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3L1.2 48.5C.4 49.9 0 51.45 0 53h27.5z" fill="#00ac47" />
      <path d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H59.8l5.85 11.45z" fill="#ea4335" />
      <path d="M43.65 25L57.4 1.2C56.05.4 54.5 0 52.9 0H34.4c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d" />
      <path d="M59.8 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc" />
      <path d="M73.4 26.5l-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25 59.8 53h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00" />
    </svg>
  );
}

export function Crlv() {
  const { vehicles, loadingVehicles } = useData();
  const { userData } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    config,
    files,
    loading: loadingConfig,
    syncing,
    syncError,
    setSyncError,
    syncFolder,
    setManualOverride,
    matchVehicle,
  } = useCrlvDocuments();

  const isAdmin = userData?.role?.toLowerCase() === 'admin';
  const canConfigure = isAdmin || userData?.role?.toLowerCase() === 'gestor';

  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');
  const [workFilter, setWorkFilter] = useState<string>('all');
  const [matchFilter, setMatchFilter] = useState<'all' | 'matched' | 'missing' | 'attention'>('all');
  const [activeView, setActiveView] = useState<'vehicles' | 'unmatched'>('vehicles');
  const [selectedVehicleIds, setSelectedVehicleIds] = useState<Set<string>>(new Set());

  // Preview modal
  const [previewState, setPreviewState] = useState<{
    file: DriveCrlvFile;
    vehicle?: any;
  } | null>(null);

  // Config modal
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [folderUrlInput, setFolderUrlInput] = useState('');

  // Manual file linking modal
  const [linkingVehicle, setLinkingVehicle] = useState<any | null>(null);

  // Batch ZIP download progress
  const [batchDownloadState, setBatchDownloadState] = useState<{
    active: boolean;
    done: number;
    total: number;
    errors: number;
  }>({ active: false, done: 0, total: 0, errors: 0 });
  const [downloadingSingleId, setDownloadingSingleId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [isHeaderScrolled, setIsHeaderScrolled] = useState(false);

  const urlSearch = searchParams.get('search');
  useEffect(() => {
    if (urlSearch !== null) {
      setSearchTerm(urlSearch);
    }
  }, [urlSearch]);

  useEffect(() => {
    const onWindowScroll = () => {
      if (window.innerWidth < 1024) {
        setIsHeaderScrolled(window.scrollY > 40);
      }
    };
    onWindowScroll();
    window.addEventListener('scroll', onWindowScroll, { passive: true });
    return () => window.removeEventListener('scroll', onWindowScroll);
  }, []);

  const handleListScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (window.innerWidth < 1024) return;
    const el = e.currentTarget;
    const scrollable = el.scrollHeight - el.clientHeight;
    if (el.scrollTop > 48 && scrollable > 160) {
      setIsHeaderScrolled(true);
    } else if (el.scrollTop <= 8) {
      setIsHeaderScrolled(false);
    }
  };

  useEffect(() => {
    if (isConfigOpen) {
      setFolderUrlInput(config?.folderUrl || '');
      setSyncError(null);
    }
  }, [isConfigOpen, config?.folderUrl, setSyncError]);

  // Deduplicate vehicles by normalized plate just like Fleet.tsx
  const uniqueVehicles = useMemo(() => {
    const seen = new Set<string>();
    return vehicles
      .filter((v) => {
        const p = normalizePlate(v.plate);
        if (!p) return true;
        if (seen.has(p)) return false;
        seen.add(p);
        return true;
      })
      .sort((a, b) => String(a.plate || '').localeCompare(String(b.plate || '')));
  }, [vehicles]);

  // Build rows with matched Drive file & documentation status
  const vehicleRows = useMemo(() => {
    return uniqueVehicles.map((v) => {
      const matchedFile = matchVehicle(v);
      const docInfo = getDocumentationStatusInfo(v);
      return {
        vehicle: v,
        matchedFile,
        docInfo,
      };
    });
  }, [uniqueVehicles, matchVehicle]);

  const unmatchedFiles = useMemo(() => {
    const matchedIds = new Set(
      vehicleRows.map((r) => r.matchedFile?.id).filter(Boolean) as string[]
    );
    return files.filter((f) => !matchedIds.has(f.id));
  }, [files, vehicleRows]);

  const uniqueWorks = useMemo(() => {
    const set = new Set<string>();
    uniqueVehicles.forEach((v) => {
      const ccs = Array.isArray(v.costCenter) ? v.costCenter : [v.costCenter];
      ccs.forEach((c: any) => {
        const clean = String(c || '').trim();
        if (clean) set.add(clean);
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [uniqueVehicles]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const qNorm = normalizePlate(searchTerm);

    return vehicleRows.filter(({ vehicle, matchedFile, docInfo }) => {
      if (matchFilter === 'matched' && !matchedFile) return false;
      if (matchFilter === 'missing' && matchedFile) return false;
      if (matchFilter === 'attention' && docInfo.state === 'valid') return false;

      if (workFilter !== 'all') {
        const ccs = Array.isArray(vehicle.costCenter)
          ? vehicle.costCenter
          : [vehicle.costCenter];
        if (!ccs.some((c: any) => String(c || '').trim() === workFilter)) {
          return false;
        }
      }

      if (q) {
        const plateNorm = normalizePlate(vehicle.plate);
        const matchesPlate = qNorm.length >= 2 && plateNorm.includes(qNorm);
        const matchesText =
          String(vehicle.plate || '').toLowerCase().includes(q) ||
          String(vehicle.brand || '').toLowerCase().includes(q) ||
          String(vehicle.model || '').toLowerCase().includes(q) ||
          String(vehicle.renavam || '').toLowerCase().includes(q) ||
          String(matchedFile?.name || '').toLowerCase().includes(q) ||
          (Array.isArray(vehicle.costCenter)
            ? vehicle.costCenter.join(' ').toLowerCase()
            : String(vehicle.costCenter || '').toLowerCase()
          ).includes(q);
        if (!matchesPlate && !matchesText) return false;
      }

      return true;
    });
  }, [vehicleRows, matchFilter, workFilter, searchTerm]);

  const stats = useMemo(() => {
    const total = vehicleRows.length;
    const matched = vehicleRows.filter((r) => r.matchedFile).length;
    const missing = total - matched;
    const expiredOrPending = vehicleRows.filter((r) => r.docInfo.state !== 'valid').length;
    const coveragePct = total > 0 ? Math.round((matched / total) * 100) : 0;
    return { total, matched, missing, expiredOrPending, coveragePct };
  }, [vehicleRows]);

  const handleSyncNow = async () => {
    if (!config?.folderUrl) {
      setIsConfigOpen(true);
      return;
    }
    const res = await syncFolder();
    if (res.ok) {
      setToastMsg({
        type: 'success',
        text: `Sincronização concluída! ${res.filesCount} documento(s) encontrado(s) na pasta do Google Drive.`,
      });
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await syncFolder(folderUrlInput);
    if (res.ok) {
      setIsConfigOpen(false);
      setToastMsg({
        type: 'success',
        text: `Pasta conectada! ${res.filesCount} documento(s) indexado(s) automaticamente pela placa.`,
      });
    }
  };

  const handleSingleDownload = async (file: DriveCrlvFile, plate?: string) => {
    setDownloadingSingleId(file.id);
    const filename = plate
      ? `CRLV_${String(plate).replace(/[^A-Za-z0-9-]/g, '')}.pdf`
      : file.name;
    try {
      const res = await fetch(getDriveProxyFileUrl(file.id, { download: true, filename }));
      if (!res.ok) {
        window.open(getDriveViewUrl(file.id), '_blank', 'noopener,noreferrer');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      window.open(getDriveViewUrl(file.id), '_blank', 'noopener,noreferrer');
    } finally {
      setDownloadingSingleId(null);
    }
  };

  const downloadableTargets = useMemo(() => {
    if (selectedVehicleIds.size > 0) {
      return vehicleRows.filter(
        (r) => selectedVehicleIds.has(r.vehicle.id) && r.matchedFile
      );
    }
    return filteredRows.filter((r) => r.matchedFile);
  }, [selectedVehicleIds, vehicleRows, filteredRows]);

  const handleBatchZipDownload = async () => {
    if (downloadableTargets.length === 0) return;

    setBatchDownloadState({
      active: true,
      done: 0,
      total: downloadableTargets.length,
      errors: 0,
    });

    const zip = new JSZip();
    let doneCount = 0;
    let errCount = 0;

    // Fetch in concurrency batches of 4
    const CONCURRENCY = 4;
    for (let i = 0; i < downloadableTargets.length; i += CONCURRENCY) {
      const chunk = downloadableTargets.slice(i, i + CONCURRENCY);
      await Promise.all(
        chunk.map(async ({ vehicle, matchedFile }) => {
          if (!matchedFile) return;
          const safePlate = String(vehicle.plate || matchedFile.name).replace(/[^A-Za-z0-9-]/g, '');
          const ext = matchedFile.name.toLowerCase().endsWith('.pdf') ? '.pdf' : '';
          const entryName = ext ? `CRLV_${safePlate}${ext}` : matchedFile.name;

          try {
            const res = await fetch(
              getDriveProxyFileUrl(matchedFile.id, { download: true, filename: entryName })
            );
            if (!res.ok) throw new Error('Falha ao baixar');
            const blob = await res.blob();
            if (blob.type.includes('text/html')) throw new Error('Resposta inválida');
            zip.file(entryName, blob);
          } catch {
            errCount++;
          } finally {
            doneCount++;
            setBatchDownloadState({
              active: true,
              done: doneCount,
              total: downloadableTargets.length,
              errors: errCount,
            });
          }
        })
      );
    }

    const fileCountInZip = Object.keys(zip.files).length;
    if (fileCountInZip > 0) {
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `CRLVs_Rota360_${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setToastMsg({
        type: errCount > 0 ? 'error' : 'success',
        text:
          errCount > 0
            ? `ZIP gerado com ${fileCountInZip} CRLV(s). ${errCount} arquivo(s) não puderam ser baixados.`
            : `Download em massa concluído! ${fileCountInZip} CRLV(s) compactado(s) no ZIP.`,
      });
    } else {
      setToastMsg({
        type: 'error',
        text: 'Não foi possível baixar os PDFs do Google Drive. Verifique se os arquivos estão públicos para leitura.',
      });
    }

    setBatchDownloadState({ active: false, done: 0, total: 0, errors: 0 });
  };

  const toggleSelectVehicle = (id: string) => {
    setSelectedVehicleIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredWithDoc = filteredRows.filter((r) => r.matchedFile);
  const allFilteredMatchedSelected =
    filteredWithDoc.length > 0 &&
    filteredWithDoc.every((r) => selectedVehicleIds.has(r.vehicle.id));

  return (
    <motion.div
      className="max-w-[1440px] mx-auto pb-12 lg:pb-0 lg:h-[calc(100vh-4rem)] lg:flex lg:flex-col"
      initial="hidden"
      animate="visible"
      variants={containerVariants}
    >
      {/* PDF Preview Modal */}
      <CrlvPreviewModal
        isOpen={Boolean(previewState)}
        onClose={() => setPreviewState(null)}
        file={previewState?.file || null}
        vehicle={previewState?.vehicle || null}
      />

      {/* Config Drive Folder Modal */}
      {isConfigOpen && (
        <div
          className="fixed inset-0 z-[2600] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setIsConfigOpen(false)}
        >
          <form
            onSubmit={handleSaveConfig}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-surface-container-lowest border border-outline-variant rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
          >
            <div className="px-6 py-4 border-b border-outline-variant bg-surface-container-low flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <span className="material-symbols-outlined">add_to_drive</span>
                </div>
                <div>
                  <h3 className="text-lg font-bold text-on-surface">
                    Pasta Central de CRLVs (Google Drive)
                  </h3>
                  <p className="text-xs text-on-surface-variant">
                    Configure uma única vez para vincular os PDFs pela placa.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsConfigOpen(false)}
                className="p-1.5 rounded-lg text-on-surface-variant hover:text-error"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-4 rounded-xl bg-primary/5 border border-primary/20 space-y-2 text-xs text-on-surface">
                <p className="font-bold text-primary flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">tips_and_updates</span>
                  Como funciona o vínculo automático
                </p>
                <p className="text-on-surface-variant leading-relaxed">
                  1. No Google Drive, abra a <strong>pasta</strong> dos CRLVs e compartilhe como <strong>"Qualquer pessoa com o link pode visualizar"</strong>.<br />
                  2. Nomeie cada PDF contendo a placa do veículo (ex: <code className="px-1 py-0.5 bg-surface-container rounded font-mono">CRLV_2026_FQF0G77.pdf</code> ou <code className="px-1 py-0.5 bg-surface-container rounded font-mono">PXT4585.pdf</code>).<br />
                  3. Copie o <strong>link da pasta</strong> (<code className="px-1 py-0.5 bg-surface-container rounded font-mono">.../drive/folders/...</code>) e cole abaixo.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">
                  Link da Pasta do Google Drive
                </label>
                <input
                  type="text"
                  required
                  value={folderUrlInput}
                  onChange={(e) => setFolderUrlInput(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/..."
                  className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-4 py-2.5 text-sm text-on-surface outline-none focus:border-primary"
                />
              </div>

              {syncError && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs font-semibold text-red-700 dark:text-red-300 flex items-start gap-2">
                  <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
                  <span>{syncError}</span>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-outline-variant bg-surface-container-low flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setIsConfigOpen(false)}
                disabled={syncing}
                className="px-4 py-2 rounded-xl border border-outline-variant text-xs font-bold text-on-surface hover:bg-surface-container"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={syncing || !folderUrlInput.trim()}
                className="px-5 py-2 rounded-xl bg-primary text-on-primary text-xs font-bold hover:opacity-90 disabled:opacity-50 flex items-center gap-2 shadow-sm"
              >
                {syncing ? (
                  <>
                    <span className="material-symbols-outlined animate-spin text-[16px]">progress_activity</span>
                    Sincronizando Pasta...
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[16px]">sync</span>
                    Salvar e Sincronizar
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Link Modal for edge-case filenames */}
      {linkingVehicle && (
        <div
          className="fixed inset-0 z-[2600] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setLinkingVehicle(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-surface-container-lowest border border-outline-variant rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
          >
            <div className="px-6 py-4 border-b border-outline-variant bg-surface-container-low flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-on-surface">
                  Vincular Arquivo Manualmente · <PrivateValue value={linkingVehicle.plate} />
                </h3>
                <p className="text-xs text-on-surface-variant">
                  Escolha um arquivo da pasta do Drive caso o nome do PDF esteja diferente da placa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLinkingVehicle(null)}
                className="p-1 rounded-lg text-on-surface-variant hover:text-error"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="p-4 overflow-y-auto divide-y divide-outline-variant/30 flex-1">
              {files.length === 0 ? (
                <p className="text-sm text-center py-8 text-on-surface-variant">
                  Nenhum arquivo sincronizado na pasta ainda.
                </p>
              ) : (
                files.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={async () => {
                      await setManualOverride(linkingVehicle.id, f.id);
                      setLinkingVehicle(null);
                      setToastMsg({
                        type: 'success',
                        text: `Arquivo "${f.name}" vinculado ao veículo ${linkingVehicle.plate}.`,
                      });
                    }}
                    className="w-full px-3 py-2.5 text-left hover:bg-surface-container-low rounded-lg flex items-center justify-between gap-2 transition-colors"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="material-symbols-outlined text-primary text-[18px]">picture_as_pdf</span>
                      <span className="text-sm font-medium text-on-surface truncate">{f.name}</span>
                    </span>
                    <span className="text-xs font-semibold text-primary shrink-0">Vincular</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Smart Header */}
      <motion.div
        className={`shrink-0 sticky top-14 lg:static z-30 transition-all duration-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
          isHeaderScrolled
            ? '-mx-4 md:-mx-8 px-4 md:px-8 lg:mx-0 lg:px-0 py-3 lg:py-2 mb-4 bg-surface/95 lg:bg-transparent backdrop-blur-xl lg:backdrop-blur-none border-b border-outline-variant/60 shadow-sm lg:shadow-none'
            : 'mb-5 lg:items-end gap-4'
        }`}
        variants={itemVariants}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h2
              className={`font-semibold text-primary transition-all duration-200 ${
                isHeaderScrolled ? 'text-xl sm:text-2xl mb-0' : 'text-[32px] mb-2'
              }`}
            >
              Central de CRLV Digital
            </h2>
            {isHeaderScrolled && config?.lastSyncAt && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-[11px] font-semibold">
                <span className="material-symbols-outlined text-[13px]">cloud_done</span>
                {files.length} arquivo(s)
              </span>
            )}
          </div>
          {!isHeaderScrolled && (
            <>
              <p className="text-base text-on-surface-variant">
                Consulta, visualização e download dos licenciamentos diretamente da pasta centralizada no Google Drive.
              </p>
              {config?.lastSyncAt && (
                <p className="text-xs text-on-surface-variant/80 mt-1.5 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[15px] text-primary">cloud_done</span>
                  <span>
                    Última sincronização em {new Date(config.lastSyncAt).toLocaleString('pt-BR')} ·{' '}
                    <strong>{files.length}</strong> arquivo(s) na pasta
                  </span>
                </p>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {(config?.folderUrl || config?.folderId) && (
            <a
              href={
                config?.folderUrl ||
                `https://drive.google.com/drive/folders/${encodeURIComponent(config.folderId)}`
              }
              target="_blank"
              rel="noopener noreferrer"
              className={`rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface font-semibold hover:bg-surface-container transition-all flex items-center gap-2 shadow-sm ${
                isHeaderScrolled ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-sm'
              }`}
              title="Abrir a pasta no Google Drive em uma nova aba"
            >
              <GoogleDriveIcon className="w-[18px] h-[18px] shrink-0" />
              <span>Abrir Pasta no Drive</span>
              <span className="material-symbols-outlined text-[16px] text-on-surface-variant">open_in_new</span>
            </a>
          )}

          {canConfigure && config?.folderUrl && (
            <button
              type="button"
              onClick={() => setIsConfigOpen(true)}
              className={`rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface font-semibold hover:bg-surface-container transition-all flex items-center gap-2 shadow-sm ${
                isHeaderScrolled ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-sm'
              }`}
            >
              <GoogleDriveIcon className="w-[18px] h-[18px] shrink-0" />
              Editar Pasta do Drive
            </button>
          )}

          {config?.folderUrl && (
            <button
              type="button"
              onClick={handleSyncNow}
              disabled={syncing}
              className={`rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface font-semibold hover:bg-surface-container transition-all flex items-center gap-2 shadow-sm disabled:opacity-50 ${
                isHeaderScrolled ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-sm'
              }`}
            >
              <span className={`material-symbols-outlined text-[19px] text-primary ${syncing ? 'animate-spin' : ''}`}>
                sync
              </span>
              {syncing ? 'Sincronizando...' : 'Sincronizar Drive'}
            </button>
          )}

          <button
            type="button"
            onClick={handleBatchZipDownload}
            disabled={batchDownloadState.active || downloadableTargets.length === 0}
            className={`rounded-xl bg-primary text-on-primary font-bold hover:opacity-90 transition-all flex items-center gap-2 shadow-lg disabled:opacity-45 disabled:cursor-not-allowed ${
              isHeaderScrolled ? 'px-4 py-2 text-xs' : 'px-5 py-2.5 text-sm'
            }`}
          >
            <span className={`material-symbols-outlined text-[19px] ${batchDownloadState.active ? 'animate-spin' : ''}`}>
              {batchDownloadState.active ? 'progress_activity' : 'folder_zip'}
            </span>
            {batchDownloadState.active
              ? `Compactando (${batchDownloadState.done}/${batchDownloadState.total})...`
              : selectedVehicleIds.size > 0
                ? `Baixar Selecionados (${downloadableTargets.length})`
                : `Baixar em Massa ZIP (${downloadableTargets.length})`}
          </button>
        </div>
      </motion.div>

      {/* Setup callout when folder is not configured yet */}
      {!loadingConfig && !config?.folderUrl && (
        <motion.div
          variants={itemVariants}
          className="mb-8 p-6 rounded-2xl border-2 border-dashed border-primary/35 bg-primary/5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-primary text-on-primary flex items-center justify-center shrink-0 shadow-sm">
              <span className="material-symbols-outlined text-[26px]">add_to_drive</span>
            </div>
            <div>
              <h3 className="text-base font-bold text-on-surface">
                Conecte a pasta de CRLVs do Google Drive uma única vez
              </h3>
              <p className="text-sm text-on-surface-variant mt-1">
                Compartilhe a pasta dos PDFs como pública para leitura e nomeie os arquivos com a placa do veículo (ex: <strong>PXT4585.pdf</strong>). O sistema vincula cada documento automaticamente aqui e dentro da ficha do veículo em Frota.
              </p>
            </div>
          </div>
          {canConfigure && (
            <button
              type="button"
              onClick={() => setIsConfigOpen(true)}
              className="px-5 py-2.5 rounded-xl bg-primary text-on-primary font-bold text-sm hover:opacity-90 shrink-0 shadow-sm"
            >
              Configurar Link da Pasta
            </button>
          )}
        </motion.div>
      )}

      {/* Toast / Error feedback */}
      {(toastMsg || syncError) && (
        <div
          className={`mb-6 px-5 py-3.5 rounded-2xl border text-sm font-semibold flex items-center justify-between gap-3 ${
            syncError || toastMsg?.type === 'error'
              ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px]">
              {syncError || toastMsg?.type === 'error' ? 'error' : 'check_circle'}
            </span>
            <span>{syncError || toastMsg?.text}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setToastMsg(null);
              setSyncError(null);
            }}
            className="opacity-70 hover:opacity-100"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <motion.div className="shrink-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-4" variants={itemVariants}>
        <button
          type="button"
          onClick={() => {
            setActiveView('vehicles');
            setMatchFilter('all');
          }}
          className="text-left bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm hover:-translate-y-0.5 transition-transform flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="text-xs font-bold uppercase tracking-wider text-on-surface-variant">
                Total da Frota
              </p>
              <span className="text-[11px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full tabular-nums">
                {stats.coveragePct}%
              </span>
            </div>
            <p className="text-3xl font-bold text-primary tabular-nums">{stats.total}</p>
          </div>
          <div className="mt-3 space-y-1.5">
            <div className="h-2 w-full bg-surface-container-highest rounded-full overflow-hidden">
              <div
                className="h-full bg-primary rounded-full transition-all duration-700"
                style={{ width: `${Math.min(100, Math.max(0, stats.coveragePct))}%` }}
              />
            </div>
            <p className="text-xs text-on-surface-variant tabular-nums">
              Cobertura digital: {stats.coveragePct}% ({stats.matched} de {stats.total})
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveView('vehicles');
            setMatchFilter('matched');
          }}
          className="text-left bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm hover:-translate-y-0.5 transition-transform"
        >
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 mb-1">
            CRLVs Localizados
          </p>
          <p className="text-3xl font-bold text-emerald-600 tabular-nums">{stats.matched}</p>
          <p className="text-xs text-on-surface-variant mt-1">Prontos para visualizar e baixar</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveView('vehicles');
            setMatchFilter('missing');
          }}
          className="text-left bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm hover:-translate-y-0.5 transition-transform"
        >
          <p className="text-xs font-bold uppercase tracking-wider text-amber-600 mb-1">
            Sem CRLV na Pasta
          </p>
          <p className="text-3xl font-bold text-amber-600 tabular-nums">{stats.missing}</p>
          <p className="text-xs text-on-surface-variant mt-1">Aguardando PDF com nome da placa</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveView('vehicles');
            setMatchFilter('attention');
          }}
          className="text-left bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm hover:-translate-y-0.5 transition-transform"
        >
          <p className="text-xs font-bold uppercase tracking-wider text-error mb-1">
            Exercício Vencido / Pendente
          </p>
          <p className="text-3xl font-bold text-error tabular-nums">{stats.expiredOrPending}</p>
          <p className="text-xs text-on-surface-variant mt-1">Baseado no status da Frota</p>
        </button>
      </motion.div>

      {/* Filters & View Switcher */}
      <motion.div
        className="shrink-0 bg-surface-container-lowest border border-outline-variant rounded-2xl p-3.5 sm:p-4 mb-4 shadow-sm flex flex-wrap items-center gap-3"
        variants={itemVariants}
      >
        <div className="relative flex-1 min-w-[230px]">
          <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[20px]">
            search
          </span>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar placa, modelo, arquivo ou obra..."
            className="w-full bg-surface-container-low border border-outline-variant rounded-xl pl-10 pr-8 py-2.5 text-sm text-on-surface outline-none focus:border-primary"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          )}
        </div>

        <select
          value={workFilter}
          onChange={(e) => setWorkFilter(e.target.value)}
          className="bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2.5 text-sm font-medium text-on-surface outline-none focus:border-primary max-w-[220px]"
        >
          <option value="all">Todas as Obras</option>
          {uniqueWorks.map((w) => (
            <option key={w} value={w}>{w}</option>
          ))}
        </select>

        <select
          value={matchFilter}
          onChange={(e) => setMatchFilter(e.target.value as any)}
          className="bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2.5 text-sm font-medium text-on-surface outline-none focus:border-primary"
        >
          <option value="all">Todos os Veículos</option>
          <option value="matched">Com CRLV Localizado</option>
          <option value="missing">Sem CRLV na Pasta</option>
          <option value="attention">Documentação Vencida/Pendente</option>
        </select>

        <div className="flex items-center gap-1.5 ml-auto">
          <button
            type="button"
            onClick={() => setActiveView('vehicles')}
            className={`px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
              activeView === 'vehicles'
                ? 'bg-primary text-on-primary'
                : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Veículos ({filteredRows.length})
          </button>
          {unmatchedFiles.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveView('unmatched')}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                activeView === 'unmatched'
                  ? 'bg-amber-500 text-white'
                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30'
              }`}
            >
              Arquivos Não Vinculados ({unmatchedFiles.length})
            </button>
          )}
        </div>
      </motion.div>

      {/* Main Content */}
      {loadingVehicles || loadingConfig ? (
        <div className="py-20 flex justify-center">
          <span className="material-symbols-outlined animate-spin text-4xl text-primary">
            progress_activity
          </span>
        </div>
      ) : activeView === 'unmatched' ? (
        <div className="lg:flex-1 lg:min-h-0 flex flex-col bg-surface-container-lowest border border-outline-variant rounded-2xl shadow-sm overflow-hidden">
          <div className="shrink-0 px-6 py-4 border-b border-outline-variant bg-surface-container-low flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-on-surface">
                Arquivos no Drive sem correspondência automática com placa
              </h3>
              <p className="text-xs text-on-surface-variant">
                Renomeie esses PDFs com a placa do veículo no Google Drive ou vincule manualmente na aba Veículos.
              </p>
            </div>
          </div>
          <div onScroll={handleListScroll} className="lg:flex-1 overflow-y-auto divide-y divide-outline-variant/40">
            {unmatchedFiles.map((file) => (
              <div
                key={file.id}
                className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-surface-container-low/40"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="material-symbols-outlined text-primary">picture_as_pdf</span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-on-surface truncate">{file.name}</p>
                    {file.modifiedTime && (
                      <p className="text-xs text-on-surface-variant">{file.modifiedTime}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewState({ file })}
                    className="px-3 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-bold hover:bg-primary/20 flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-[16px]">visibility</span>
                    Visualizar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSingleDownload(file)}
                    className="px-3 py-1.5 rounded-lg border border-outline-variant text-on-surface text-xs font-semibold hover:bg-surface-container flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-[16px]">download</span>
                    Baixar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="lg:flex-1 lg:min-h-[300px] flex flex-col bg-surface-container-lowest border border-outline-variant rounded-2xl shadow-sm overflow-hidden">
          {filteredRows.length === 0 ? (
            <div className="py-16 text-center px-6">
              <span className="material-symbols-outlined text-5xl text-on-surface-variant/40 mb-2 block">
                description
              </span>
              <p className="text-base font-bold text-on-surface">Nenhum veículo encontrado</p>
              <p className="text-sm text-on-surface-variant mt-1">
                Tente limpar os filtros de pesquisa para visualizar todos os documentos.
              </p>
            </div>
          ) : (
            <div onScroll={handleListScroll} className="overflow-x-auto lg:flex-1 lg:overflow-y-auto">
              <table className="w-full text-left border-collapse min-w-[880px]">
                <thead className="sticky top-0 z-20 bg-surface-container-low/95 backdrop-blur-md shadow-[0_1px_0_0_rgba(0,0,0,0.06)]">
                  <tr className="border-b border-outline-variant text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                    <th className="py-3.5 px-4 w-10">
                      <input
                        type="checkbox"
                        checked={allFilteredMatchedSelected}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedVehicleIds(
                              new Set(filteredWithDoc.map((r) => r.vehicle.id))
                            );
                          } else {
                            setSelectedVehicleIds(new Set());
                          }
                        }}
                        className="w-4 h-4 accent-primary cursor-pointer"
                        title="Selecionar todos com CRLV localizado"
                      />
                    </th>
                    <th className="py-3.5 px-4">Veículo / Placa</th>
                    <th className="py-3.5 px-4">Obra / CC</th>
                    <th className="py-3.5 px-4">Status Documentação</th>
                    <th className="py-3.5 px-4">Arquivo no Google Drive</th>
                    <th className="py-3.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/40">
                  {filteredRows.map(({ vehicle, matchedFile, docInfo }) => {
                    const cc =
                      (Array.isArray(vehicle.costCenter)
                        ? vehicle.costCenter.join(', ')
                        : vehicle.costCenter) || 'Não atribuída';
                    const isChecked = selectedVehicleIds.has(vehicle.id);

                    return (
                      <tr
                        key={vehicle.id}
                        className={`transition-colors ${
                          isChecked ? 'bg-primary/5' : 'hover:bg-surface-container-low/50'
                        }`}
                      >
                        <td className="py-3.5 px-4">
                          <input
                            type="checkbox"
                            disabled={!matchedFile}
                            checked={isChecked}
                            onChange={() => toggleSelectVehicle(vehicle.id)}
                            className="w-4 h-4 accent-primary cursor-pointer disabled:opacity-30"
                          />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-xl border border-outline-variant bg-white overflow-hidden shrink-0 flex items-center justify-center p-0.5">
                              <img
                                src={
                                  vehicle.imageUrl ||
                                  'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&q=80&w=200'
                                }
                                alt={vehicle.plate}
                                className="w-full h-full object-contain"
                              />
                            </div>
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(`/fleet?vehicleId=${encodeURIComponent(vehicle.id)}`)
                                }
                                className="text-sm font-bold text-primary hover:underline block"
                              >
                                <PrivateValue value={vehicle.plate || 'Sem Placa'} />
                              </button>
                              <p className="text-xs text-on-surface-variant truncate max-w-[200px]">
                                {vehicle.brand} {vehicle.model}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold text-on-surface-variant uppercase">
                          {String(cc).replace(/logística - região sul/gi, '').trim() || 'Geral'}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                              docInfo.state === 'valid'
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                                : docInfo.state === 'expired'
                                  ? 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/25'
                                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'
                            }`}
                          >
                            <span className="material-symbols-outlined text-[14px]">
                              {docInfo.state === 'valid'
                                ? 'verified'
                                : docInfo.state === 'expired'
                                  ? 'warning'
                                  : 'pending_actions'}
                            </span>
                            {docInfo.yearLabel} · {docInfo.shortLabel}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          {matchedFile ? (
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="material-symbols-outlined text-primary text-[18px] shrink-0">
                                picture_as_pdf
                              </span>
                              <span className="text-xs font-semibold text-on-surface truncate max-w-[220px]">
                                {matchedFile.name}
                              </span>
                              {config?.manualOverrides?.[vehicle.id] && canConfigure && (
                                <button
                                  type="button"
                                  onClick={() => setManualOverride(vehicle.id, null)}
                                  className="text-[10px] text-on-surface-variant hover:text-error underline shrink-0"
                                  title="Remover vínculo manual"
                                >
                                  desvincular
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-on-surface-variant/75 italic">
                                Não localizado ({normalizePlate(vehicle.plate)}.pdf)
                              </span>
                              {canConfigure && files.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setLinkingVehicle(vehicle)}
                                  className="text-[11px] font-bold text-primary hover:underline shrink-0"
                                >
                                  Vincular
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {matchedFile ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewState({ file: matchedFile, vehicle })
                                }
                                className="px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-bold hover:opacity-90 transition-opacity flex items-center gap-1"
                              >
                                <span className="material-symbols-outlined text-[15px]">
                                  visibility
                                </span>
                                Abrir
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleSingleDownload(matchedFile, vehicle.plate)
                                }
                                disabled={downloadingSingleId === matchedFile.id}
                                className="p-1.5 rounded-lg border border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container transition-colors"
                                title="Baixar PDF"
                              >
                                <span
                                  className={`material-symbols-outlined text-[17px] ${
                                    downloadingSingleId === matchedFile.id ? 'animate-spin' : ''
                                  }`}
                                >
                                  {downloadingSingleId === matchedFile.id
                                    ? 'progress_activity'
                                    : 'download'}
                                </span>
                              </button>
                              <a
                                href={getDriveViewUrl(matchedFile.id)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 rounded-lg border border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container transition-colors"
                                title="Abrir no Google Drive"
                              >
                                <span className="material-symbols-outlined text-[17px]">
                                  open_in_new
                                </span>
                              </a>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                navigate(`/fleet?vehicleId=${encodeURIComponent(vehicle.id)}`)
                              }
                              className="px-3 py-1.5 rounded-lg border border-outline-variant text-xs font-semibold text-on-surface-variant hover:text-primary hover:bg-surface-container-low transition-colors"
                            >
                              Ficha do Veículo
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}
