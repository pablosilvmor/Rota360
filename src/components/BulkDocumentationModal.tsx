import React, { useState, useMemo, useEffect } from 'react';
import { doc, writeBatch, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { logAudit } from '../lib/audit';
import { useAuth } from '../contexts/AuthContext';
import { PrivateValue } from '../contexts/PrivacyContext';
import { getDocumentationStatusInfo } from '../lib/documentationStatus';

interface BulkDocumentationModalProps {
  isOpen: boolean;
  onClose: () => void;
  vehicles: any[];
  works: any[];
}

interface StagedDocEdit {
  exerciceYear: string;
  exerciceStatus: 'VÁLIDA' | 'Vencido' | 'Pendente';
  docNotes?: string;
}

export function BulkDocumentationModal({
  isOpen,
  onClose,
  vehicles,
  works,
}: BulkDocumentationModalProps) {
  const { user, userData } = useAuth();
  const currentYear = new Date().getFullYear();
  const yearOptions = [
    String(currentYear - 2),
    String(currentYear - 1),
    String(currentYear),
    String(currentYear + 1),
  ];

  const [searchTerm, setSearchTerm] = useState('');
  const [statusTab, setStatusTab] = useState<'all' | 'valid' | 'expired' | 'pending' | 'modified'>('all');
  const [workFilter, setWorkFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [stagedEdits, setStagedEdits] = useState<Record<string, StagedDocEdit>>({});

  // Batch toolbar state
  const [batchYear, setBatchYear] = useState<string>(String(currentYear));
  const [batchStatus, setBatchStatus] = useState<'VÁLIDA' | 'Vencido' | 'Pendente'>('VÁLIDA');
  const [batchNotes, setBatchNotes] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSearchTerm('');
      setStatusTab('all');
      setWorkFilter('all');
      setSelectedIds(new Set());
      setStagedEdits({});
      setBatchYear(String(currentYear));
      setBatchStatus('VÁLIDA');
      setBatchNotes('');
      setFeedback(null);
    }
  }, [isOpen, currentYear]);

  const getEffectiveVehicle = (v: any) => {
    const staged = stagedEdits[v.id];
    if (!staged) return v;
    return {
      ...v,
      exerciceYear: staged.exerciceYear,
      exerciceStatus: staged.exerciceStatus,
      docNotes: staged.docNotes ?? v.docNotes,
    };
  };

  const metrics = useMemo(() => {
    let valid = 0;
    let expired = 0;
    let pending = 0;
    vehicles.forEach((v) => {
      const info = getDocumentationStatusInfo(getEffectiveVehicle(v));
      if (info.state === 'valid') valid++;
      else if (info.state === 'expired') expired++;
      else pending++;
    });
    const total = vehicles.length || 1;
    const compliancePct = Math.round((valid / total) * 100);
    return { total: vehicles.length, valid, expired, pending, compliancePct };
  }, [vehicles, stagedEdits]);

  const modifiedCount = useMemo(() => {
    return Object.entries(stagedEdits).filter(([id, edit]) => {
      const orig = vehicles.find((v) => v.id === id);
      if (!orig) return false;
      const origStatus = getDocumentationStatusInfo(orig).shortLabel;
      const origYear = String(orig.exerciceYear || '').trim();
      return (
        edit.exerciceYear.trim() !== origYear ||
        edit.exerciceStatus !== origStatus ||
        (edit.docNotes !== undefined && edit.docNotes !== (orig.docNotes || ''))
      );
    }).length;
  }, [stagedEdits, vehicles]);

  const filteredVehicles = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return vehicles.filter((v) => {
      const eff = getEffectiveVehicle(v);
      const info = getDocumentationStatusInfo(eff);

      if (statusTab === 'valid' && info.state !== 'valid') return false;
      if (statusTab === 'expired' && info.state !== 'expired') return false;
      if (statusTab === 'pending' && info.state !== 'pending') return false;
      if (statusTab === 'modified' && !stagedEdits[v.id]) return false;

      if (workFilter !== 'all') {
        const ccs = Array.isArray(v.costCenter) ? v.costCenter : [v.costCenter];
        if (!ccs.some((c: any) => String(c || '').trim() === workFilter)) return false;
      }

      if (q) {
        const plate = String(v.plate || '').toLowerCase();
        const model = String(v.model || '').toLowerCase();
        const brand = String(v.brand || '').toLowerCase();
        const renavam = String(v.renavam || '').toLowerCase();
        const cc = Array.isArray(v.costCenter) ? v.costCenter.join(' ').toLowerCase() : String(v.costCenter || '').toLowerCase();
        if (!plate.includes(q) && !model.includes(q) && !brand.includes(q) && !renavam.includes(q) && !cc.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [vehicles, stagedEdits, searchTerm, statusTab, workFilter]);

  const uniqueWorks = useMemo(() => {
    const set = new Set<string>();
    works.forEach((w) => {
      if (w?.name) set.add(w.name);
    });
    vehicles.forEach((v) => {
      const ccs = Array.isArray(v.costCenter) ? v.costCenter : [v.costCenter];
      ccs.forEach((c: any) => {
        if (c && String(c).trim()) set.add(String(c).trim());
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [works, vehicles]);

  if (!isOpen) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredVehicles.map((v) => v.id)));
  };

  const selectOutdatedOrPending = () => {
    const ids = filteredVehicles
      .filter((v) => {
        const info = getDocumentationStatusInfo(getEffectiveVehicle(v));
        return info.state !== 'valid';
      })
      .map((v) => v.id);
    setSelectedIds(new Set(ids));
  };

  const stageChangeForVehicle = (
    v: any,
    patch: Partial<StagedDocEdit>
  ) => {
    const currentEff = getEffectiveVehicle(v);
    const currentInfo = getDocumentationStatusInfo(currentEff);
    const nextEdit: StagedDocEdit = {
      exerciceYear: patch.exerciceYear !== undefined ? patch.exerciceYear : String(currentEff.exerciceYear || ''),
      exerciceStatus: patch.exerciceStatus !== undefined ? patch.exerciceStatus : currentInfo.shortLabel,
      docNotes: patch.docNotes !== undefined ? patch.docNotes : currentEff.docNotes,
    };

    const origStatus = getDocumentationStatusInfo(v).shortLabel;
    const origYear = String(v.exerciceYear || '').trim();
    const isSameAsOriginal =
      nextEdit.exerciceYear.trim() === origYear &&
      nextEdit.exerciceStatus === origStatus &&
      (nextEdit.docNotes ?? '') === (v.docNotes || '');

    setStagedEdits((prev) => {
      const next = { ...prev };
      if (isSameAsOriginal) {
        delete next[v.id];
      } else {
        next[v.id] = nextEdit;
      }
      return next;
    });
  };

  const applyBatchToSelected = (
    overrideYear?: string,
    overrideStatus?: 'VÁLIDA' | 'Vencido' | 'Pendente',
    autoRule?: boolean
  ) => {
    if (selectedIds.size === 0) return;
    const targetYear = overrideYear !== undefined ? overrideYear : batchYear;
    const targetStatus = overrideStatus !== undefined ? overrideStatus : batchStatus;

    setStagedEdits((prev) => {
      const next = { ...prev };
      vehicles.forEach((v) => {
        if (!selectedIds.has(v.id)) return;
        const currEff = prev[v.id] ? { ...v, ...prev[v.id] } : v;
        const effYear = autoRule ? String(currEff.exerciceYear || '').trim() : targetYear.trim();
        let effStatus: 'VÁLIDA' | 'Vencido' | 'Pendente' = targetStatus;

        if (autoRule) {
          const yNum = parseInt(effYear, 10);
          if (!effYear || isNaN(yNum)) {
            effStatus = 'Pendente';
          } else if (yNum < currentYear) {
            effStatus = 'Vencido';
          } else {
            effStatus = 'VÁLIDA';
          }
        }

        const nextNotes = batchNotes.trim() ? batchNotes.trim() : currEff.docNotes;
        const origStatus = getDocumentationStatusInfo(v).shortLabel;
        const origYear = String(v.exerciceYear || '').trim();

        const isSame =
          effYear === origYear &&
          effStatus === origStatus &&
          (nextNotes || '') === (v.docNotes || '');

        if (isSame) {
          delete next[v.id];
        } else {
          next[v.id] = {
            exerciceYear: effYear,
            exerciceStatus: effStatus,
            docNotes: nextNotes,
          };
        }
      });
      return next;
    });
  };

  const handleSaveBatch = async () => {
    const entries = Object.entries(stagedEdits).filter(([id, edit]) => {
      const orig = vehicles.find((v) => v.id === id);
      if (!orig) return false;
      const origStatus = getDocumentationStatusInfo(orig).shortLabel;
      const origYear = String(orig.exerciceYear || '').trim();
      return (
        edit.exerciceYear.trim() !== origYear ||
        edit.exerciceStatus !== origStatus ||
        (edit.docNotes !== undefined && edit.docNotes !== (orig.docNotes || ''))
      );
    });

    if (entries.length === 0) return;

    setIsSaving(true);
    setFeedback(null);
    try {
      const now = Date.now();
      const updatedBy = userData?.name || user?.email || 'Sistema';
      const CHUNK_SIZE = 400;

      for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
        const chunk = entries.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach(([id, edit]) => {
          const ref = doc(db, 'vehicles', id);
          batch.update(ref, {
            exerciceYear: edit.exerciceYear.trim(),
            exerciceStatus: edit.exerciceStatus,
            docNotes: edit.docNotes || '',
            docUpdatedAt: now,
            docUpdatedBy: updatedBy,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }

      const changedPlates = entries
        .map(([id]) => vehicles.find((v) => v.id === id)?.plate || id)
        .slice(0, 20);

      await logAudit(
        'UPDATE',
        'Frota - Documentação em Massa',
        'vehicles',
        `lote_${entries.length}_veiculos`,
        {
          totalUpdated: entries.length,
          plates: changedPlates,
          updatedBy,
        }
      );

      setStagedEdits({});
      setSelectedIds(new Set());
      setFeedback({
        type: 'success',
        text: `${entries.length} veículo(s) atualizado(s) com sucesso! Os selos de documentação já refletem a nova situação.`,
      });
    } catch (error) {
      console.error('Erro na atualização em massa de documentação:', error);
      setFeedback({
        type: 'error',
        text: 'Erro ao salvar atualização em massa. Tente novamente.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[2500] flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl bg-surface-container-lowest border border-outline-variant rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Atualização em Massa de Documentação"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-outline-variant bg-surface-container-low flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[24px]">verified_user</span>
            </div>
            <div className="min-w-0">
              <h3 className="text-lg sm:text-xl font-bold text-on-surface truncate">
                Central de Documentação da Frota (Atualização em Massa)
              </h3>
              <p className="text-xs text-on-surface-variant truncate">
                Atualize o Exercício e o status do licenciamento (CRLV) de vários veículos de uma vez para manter os selos sempre reais.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-on-surface-variant hover:text-error hover:bg-surface-container transition-colors"
            title="Fechar"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        {/* Live Compliance Telemetry Strip */}
        <div className="px-6 py-4 border-b border-outline-variant/60 bg-surface-container-low/40 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          <div className="lg:col-span-5 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-on-surface-variant uppercase tracking-wider">Conformidade Documental (Prévia)</span>
              <span className="text-primary font-bold tabular-nums">{metrics.compliancePct}% em dia</span>
            </div>
            <div className="h-2.5 w-full bg-surface-container rounded-full overflow-hidden flex">
              <div
                className="bg-emerald-500 transition-all duration-300"
                style={{ width: `${metrics.total ? (metrics.valid / metrics.total) * 100 : 0}%` }}
              />
              <div
                className="bg-amber-500 transition-all duration-300"
                style={{ width: `${metrics.total ? (metrics.pending / metrics.total) * 100 : 0}%` }}
              />
              <div
                className="bg-red-500 transition-all duration-300"
                style={{ width: `${metrics.total ? (metrics.expired / metrics.total) * 100 : 0}%` }}
              />
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => setStatusTab('all')}
              className={`px-3 py-2 rounded-xl border text-left transition-all ${
                statusTab === 'all'
                  ? 'border-primary bg-primary/10'
                  : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container'
              }`}
            >
              <span className="text-[10px] font-bold uppercase text-on-surface-variant block">Total Frota</span>
              <span className="text-lg font-bold text-on-surface tabular-nums">{metrics.total}</span>
            </button>
            <button
              type="button"
              onClick={() => setStatusTab('valid')}
              className={`px-3 py-2 rounded-xl border text-left transition-all ${
                statusTab === 'valid'
                  ? 'border-emerald-500 bg-emerald-500/10'
                  : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container'
              }`}
            >
              <span className="text-[10px] font-bold uppercase text-emerald-600 block">Em Dia</span>
              <span className="text-lg font-bold text-emerald-600 tabular-nums">{metrics.valid}</span>
            </button>
            <button
              type="button"
              onClick={() => setStatusTab('expired')}
              className={`px-3 py-2 rounded-xl border text-left transition-all ${
                statusTab === 'expired'
                  ? 'border-red-500 bg-red-500/10'
                  : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container'
              }`}
            >
              <span className="text-[10px] font-bold uppercase text-red-600 block">Vencidos</span>
              <span className="text-lg font-bold text-red-600 tabular-nums">{metrics.expired}</span>
            </button>
            <button
              type="button"
              onClick={() => setStatusTab('pending')}
              className={`px-3 py-2 rounded-xl border text-left transition-all ${
                statusTab === 'pending'
                  ? 'border-amber-500 bg-amber-500/10'
                  : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container'
              }`}
            >
              <span className="text-[10px] font-bold uppercase text-amber-600 block">Pendentes</span>
              <span className="text-lg font-bold text-amber-600 tabular-nums">{metrics.pending}</span>
            </button>
          </div>
        </div>

        {/* Feedback banner */}
        {feedback && (
          <div
            className={`px-6 py-3 text-sm font-semibold flex items-center justify-between gap-3 border-b ${
              feedback.type === 'success'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20'
                : 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/20'
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px]">
                {feedback.type === 'success' ? 'check_circle' : 'error'}
              </span>
              <span>{feedback.text}</span>
            </div>
            <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        )}

        {/* Filters & Quick Selection */}
        <div className="px-6 py-3.5 border-b border-outline-variant/60 flex flex-wrap items-center gap-3 bg-surface-container-lowest">
          <div className="relative flex-1 min-w-[210px]">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">search</span>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filtrar placa, modelo, RENAVAM ou obra..."
              className="w-full bg-surface-container-low border border-outline-variant rounded-xl pl-9 pr-8 py-2 text-sm text-on-surface outline-none focus:border-primary"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            )}
          </div>

          <select
            value={workFilter}
            onChange={(e) => setWorkFilter(e.target.value)}
            className="bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-sm font-medium text-on-surface outline-none focus:border-primary max-w-[220px]"
          >
            <option value="all">Todas as Obras</option>
            {uniqueWorks.map((w) => (
              <option key={w} value={w}>{w}</option>
            ))}
          </select>

          {modifiedCount > 0 && (
            <button
              type="button"
              onClick={() => setStatusTab(statusTab === 'modified' ? 'all' : 'modified')}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                statusTab === 'modified'
                  ? 'bg-primary text-on-primary border-primary'
                  : 'bg-primary/10 text-primary border-primary/30'
              }`}
            >
              Alterados ({modifiedCount})
            </button>
          )}

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={selectAllFiltered}
              className="px-3 py-2 rounded-xl text-xs font-semibold border border-outline-variant bg-surface-container-low hover:bg-surface-container transition-colors"
            >
              Selecionar Filtrados ({filteredVehicles.length})
            </button>
            <button
              type="button"
              onClick={selectOutdatedOrPending}
              className="px-3 py-2 rounded-xl text-xs font-semibold border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors"
            >
              Selecionar Não Verificados
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="px-2.5 py-2 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-error transition-colors"
              >
                Limpar ({selectedIds.size})
              </button>
            )}
          </div>
        </div>

        {/* Batch Action Controls when items selected */}
        {selectedIds.size > 0 && (
          <div className="px-6 py-3.5 border-b border-primary/20 bg-primary/5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px]">bolt</span>
                Ação em Lote para {selectedIds.size} veículo(s) selecionado(s)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyBatchToSelected(String(currentYear), 'VÁLIDA')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                >
                  Renovar {currentYear} (Em Dia)
                </button>
                <button
                  type="button"
                  onClick={() => applyBatchToSelected(undefined, undefined, true)}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                  title="Define automaticamente como VÁLIDA ou Vencido comparando o ano do exercício com o ano atual"
                >
                  Validar Automaticamente pelo Ano
                </button>
                <button
                  type="button"
                  onClick={() => applyBatchToSelected(batchYear, 'Pendente')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-500 text-white hover:bg-amber-600 transition-colors"
                >
                  Marcar como Pendente
                </button>
                <button
                  type="button"
                  onClick={() => applyBatchToSelected(batchYear, 'Vencido')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-red-600 text-white hover:bg-red-700 transition-colors"
                >
                  Marcar como Vencido
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                  Exercício (Ano)
                </label>
                <div className="flex items-center gap-1">
                  {yearOptions.map((y) => (
                    <button
                      key={y}
                      type="button"
                      onClick={() => setBatchYear(y)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                        batchYear === y
                          ? 'bg-primary text-on-primary border-primary'
                          : 'bg-surface-container-lowest text-on-surface border-outline-variant hover:bg-surface-container'
                      }`}
                    >
                      {y}
                    </button>
                  ))}
                  <input
                    type="text"
                    maxLength={4}
                    value={batchYear}
                    onChange={(e) => setBatchYear(e.target.value.replace(/\D/g, ''))}
                    className="w-16 bg-surface-container-lowest border border-outline-variant rounded-lg px-2 py-1.5 text-xs font-bold text-center text-on-surface outline-none focus:border-primary"
                    placeholder="Ano"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                  Status do Selo
                </label>
                <div className="flex items-center rounded-lg border border-outline-variant bg-surface-container-lowest p-0.5">
                  {(['VÁLIDA', 'Pendente', 'Vencido'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setBatchStatus(st)}
                      className={`px-3 py-1 rounded-md text-xs font-bold transition-colors ${
                        batchStatus === st
                          ? st === 'VÁLIDA'
                            ? 'bg-emerald-600 text-white'
                            : st === 'Vencido'
                              ? 'bg-red-600 text-white'
                              : 'bg-amber-500 text-white'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {st === 'VÁLIDA' ? 'Em Dia' : st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 min-w-[200px]">
                <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                  Observação / Motivo (Opcional)
                </label>
                <input
                  type="text"
                  value={batchNotes}
                  onChange={(e) => setBatchNotes(e.target.value)}
                  placeholder="Ex: CRLV 2026 conferido no DETRAN"
                  className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-1.5 text-xs text-on-surface outline-none focus:border-primary"
                />
              </div>

              <button
                type="button"
                onClick={() => applyBatchToSelected()}
                className="px-4 py-2 bg-primary text-on-primary rounded-lg text-xs font-bold hover:opacity-90 transition-opacity flex items-center gap-1.5 shadow-sm"
              >
                <span className="material-symbols-outlined text-[16px]">done_all</span>
                Aplicar na Prévia
              </button>
            </div>
          </div>
        )}

        {/* Vehicle Interactive Table */}
        <div className="flex-1 overflow-y-auto">
          {filteredVehicles.length === 0 ? (
            <div className="py-16 text-center px-6">
              <span className="material-symbols-outlined text-[44px] text-on-surface-variant/40 mb-2 block">directions_car</span>
              <p className="text-sm font-semibold text-on-surface">Nenhum veículo encontrado com os filtros atuais</p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead className="sticky top-0 z-10 bg-surface-container-low border-b border-outline-variant">
                <tr className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      checked={filteredVehicles.length > 0 && filteredVehicles.every((v) => selectedIds.has(v.id))}
                      onChange={(e) => {
                        if (e.target.checked) selectAllFiltered();
                        else setSelectedIds(new Set());
                      }}
                      className="w-4 h-4 accent-primary cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-4">Veículo / Obra</th>
                  <th className="py-3 px-4 w-32">Exercício</th>
                  <th className="py-3 px-4">Status da Documentação</th>
                  <th className="py-3 px-4">Prévia do Selo</th>
                  <th className="py-3 px-4 text-right w-20">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/40">
                {filteredVehicles.map((v) => {
                  const isChecked = selectedIds.has(v.id);
                  const eff = getEffectiveVehicle(v);
                  const effInfo = getDocumentationStatusInfo(eff);
                  const isModified = Boolean(stagedEdits[v.id]);
                  const cc = Array.isArray(v.costCenter) ? v.costCenter.join(', ') : (v.costCenter || 'Sem obra');

                  return (
                    <tr
                      key={v.id}
                      className={`transition-colors ${
                        isModified
                          ? 'bg-primary/5'
                          : isChecked
                            ? 'bg-surface-container-low/70'
                            : 'hover:bg-surface-container-low/40'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelect(v.id)}
                          className="w-4 h-4 accent-primary cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-primary">
                                <PrivateValue value={v.plate || 'Sem Placa'} />
                              </span>
                              {isModified && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-primary/15 text-primary">
                                  Editado
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-on-surface-variant truncate max-w-[230px]">
                              {v.brand} {v.model} · {cc}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <input
                          type="text"
                          maxLength={4}
                          value={eff.exerciceYear || ''}
                          placeholder="Ano"
                          onChange={(e) => {
                            const nextYear = e.target.value.replace(/\D/g, '');
                            stageChangeForVehicle(v, { exerciceYear: nextYear });
                          }}
                          className="w-20 bg-surface-container-low border border-outline-variant rounded-lg px-2.5 py-1.5 text-xs font-bold text-on-surface outline-none focus:border-primary text-center tabular-nums"
                        />
                      </td>
                      <td className="py-3 px-4">
                        <div className="inline-flex items-center rounded-lg border border-outline-variant bg-surface-container-low p-0.5">
                          {(['VÁLIDA', 'Pendente', 'Vencido'] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => stageChangeForVehicle(v, { exerciceStatus: st })}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                                effInfo.shortLabel === st
                                  ? st === 'VÁLIDA'
                                    ? 'bg-emerald-600 text-white shadow-sm'
                                    : st === 'Vencido'
                                      ? 'bg-red-600 text-white shadow-sm'
                                      : 'bg-amber-500 text-white shadow-sm'
                                  : 'text-on-surface-variant hover:text-on-surface'
                              }`}
                            >
                              {st === 'VÁLIDA' ? 'Em Dia' : st}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`material-symbols-outlined text-[18px] ${
                              effInfo.state === 'valid'
                                ? 'text-emerald-600'
                                : effInfo.state === 'expired'
                                  ? 'text-red-600'
                                  : 'text-amber-600'
                            }`}
                          >
                            {effInfo.state === 'valid' ? 'verified' : effInfo.state === 'expired' ? 'warning' : 'pending_actions'}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-on-surface truncate">{effInfo.yearLabel}</p>
                            <p className="text-[11px] text-on-surface-variant truncate">{effInfo.message}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {isModified ? (
                          <button
                            type="button"
                            onClick={() =>
                              setStagedEdits((prev) => {
                                const next = { ...prev };
                                delete next[v.id];
                                return next;
                              })
                            }
                            className="p-1.5 text-xs text-on-surface-variant hover:text-error rounded-lg hover:bg-surface-container transition-colors"
                            title="Desfazer alteração desta linha"
                          >
                            <span className="material-symbols-outlined text-[18px]">undo</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-on-surface-variant/60">
                            {effInfo.updatedAtLabel || '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-outline-variant bg-surface-container-low flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-on-surface-variant">
            {modifiedCount > 0 ? (
              <span className="font-semibold text-primary">
                {modifiedCount} veículo(s) com alteração pendente na prévia.
              </span>
            ) : (
              <span>Selecione veículos para ação em lote ou clique diretamente nos botões de cada linha.</span>
            )}
          </div>
          <div className="flex items-center gap-3">
            {modifiedCount > 0 && (
              <button
                type="button"
                onClick={() => setStagedEdits({})}
                disabled={isSaving}
                className="px-4 py-2 rounded-xl border border-outline-variant text-xs font-bold text-on-surface-variant hover:bg-surface-container transition-colors"
              >
                Desfazer Tudo
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 rounded-xl border border-outline-variant text-xs font-bold text-on-surface hover:bg-surface-container transition-colors"
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={handleSaveBatch}
              disabled={modifiedCount === 0 || isSaving}
              className="px-5 py-2 rounded-xl bg-primary text-on-primary text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2 shadow-sm"
            >
              {isSaving ? (
                <>
                  <span className="material-symbols-outlined animate-spin text-[16px]">progress_activity</span>
                  Salvando Lote...
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">save</span>
                  Salvar Atualização Geral ({modifiedCount})
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
