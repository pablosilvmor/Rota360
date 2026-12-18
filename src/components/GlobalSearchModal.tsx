import React, { useState, useEffect, useMemo, useRef } from 'react';
import { collection, getDocs, limit, orderBy, query as fsQuery } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { PrivateValue } from '../contexts/PrivacyContext';
import { useCrlvDocuments } from '../hooks/useCrlvDocuments';

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (path: string) => void;
}

type SearchCategory =
  | 'vehicle'
  | 'crlv'
  | 'inspection'
  | 'fuel'
  | 'maintenance'
  | 'invoice'
  | 'driver'
  | 'autoalerta'
  | 'checklist'
  | 'tracking'
  | 'work'
  | 'screen';

interface ScreenBadgeAction {
  label: string;
  path: string;
  icon: string;
  count?: number;
}

interface SearchResultItem {
  id: string;
  category: SearchCategory;
  title: string;
  subtitle: string;
  secondaryValue?: string;
  icon: string;
  path: string;
  screenLabel?: string;
  screenActions?: ScreenBadgeAction[];
  isSensitive?: boolean;
}

const SCREEN_SHORTCUTS = [
  { name: 'Painel (Dashboard)', path: '/', icon: 'dashboard', keywords: 'inicio home resumo alertas preditivo' },
  { name: 'Frota (Veículos)', path: '/fleet', icon: 'local_shipping', keywords: 'veiculos caminhoes carros placas documentacao exercicio' },
  { name: 'CRLV (Documentos)', path: '/crlv', icon: 'description', keywords: 'crlv licenciamento pdf drive documento exercicio placa' },
  { name: 'Inspeções', path: '/inspections', icon: 'fact_check', keywords: 'checklist preventiva itens revisao' },
  { name: 'Checklist Diário', path: '/checklist', icon: 'checklist', keywords: 'checklist diario motorista inspecao' },
  { name: 'Notas Fiscais', path: '/invoices', icon: 'receipt_long', keywords: 'nf nfe danfe xml faturamento' },
  { name: 'Manutenção (OS)', path: '/maintenance', icon: 'build', keywords: 'ordens servico oficina calendario os' },
  { name: 'Motoristas', path: '/drivers', icon: 'group', keywords: 'condutores cnh cpf' },
  { name: 'Combustível', path: '/fuel', icon: 'local_gas_station', keywords: 'abastecimento km litro diesel posto' },
  { name: 'Rastreamento', path: '/tracking', icon: 'map', keywords: 'mapa gps localizacao rastreio' },
  { name: 'Relatórios', path: '/reports', icon: 'analytics', keywords: 'exportar indicadores telemetria' },
  { name: 'Obras', path: '/works', icon: 'architecture', keywords: 'centros custo destinos' },
  { name: 'AutoAlerta', path: '/autoalerta', icon: 'campaign', keywords: 'novo alerta ocorrencia motorista' },
  { name: 'Gestão AutoAlerta', path: '/autoalerta-admin', icon: 'admin_panel_settings', keywords: 'ocorrencias chamados alertas' },
  { name: 'Auditoria de Ações', path: '/audit', icon: 'history', keywords: 'logs historico alteracoes' },
];

const CATEGORY_LABELS: Record<SearchCategory, string> = {
  vehicle: 'Frota (Veículos)',
  crlv: 'CRLV Digital',
  inspection: 'Inspeções',
  fuel: 'Combustível',
  maintenance: 'Manutenção (OS)',
  invoice: 'Notas Fiscais',
  driver: 'Motoristas',
  autoalerta: 'AutoAlerta',
  checklist: 'Checklist Diário',
  tracking: 'Rastreamento',
  work: 'Obras',
  screen: 'Telas e Módulos',
};

const CATEGORY_SHORT_LABELS: Record<SearchCategory, string> = {
  vehicle: 'Frota',
  crlv: 'CRLV',
  inspection: 'Inspeções',
  fuel: 'Combustível',
  maintenance: 'Manutenção',
  invoice: 'Notas Fiscais',
  driver: 'Motoristas',
  autoalerta: 'AutoAlerta',
  checklist: 'Checklist',
  tracking: 'Rastreamento',
  work: 'Obras',
  screen: 'Módulos',
};

const normalizePlate = (val: unknown) =>
  String(val || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

export function GlobalSearchModal({ isOpen, onClose, onNavigate }: GlobalSearchModalProps) {
  const { vehicles, invoices, drivers, fuelRecords } = useData();
  const { userData } = useAuth();
  const { files: crlvFiles, matchVehicle: matchCrlvVehicle } = useCrlvDocuments();
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<'all' | SearchCategory>('all');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [maintenanceOrders, setMaintenanceOrders] = useState<any[]>([]);
  const [autoAlertas, setAutoAlertas] = useState<any[]>([]);
  const [checklists, setChecklists] = useState<any[]>([]);
  const [works, setWorks] = useState<any[]>([]);
  const [loadingExtra, setLoadingExtra] = useState(false);
  const hasFetchedExtraRef = useRef(false);

  const isAdmin = userData?.role?.toLowerCase() === 'admin';
  const allowedScreens = userData?.allowedScreens || [];
  const hasAccess = (path: string) => {
    if (path === '/' || path === '/profile') return true;
    return isAdmin || allowedScreens.includes(path);
  };

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveCategory('all');
      setSelectedIndex(0);
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 40);

      if (!hasFetchedExtraRef.current) {
        hasFetchedExtraRef.current = true;
        setLoadingExtra(true);
        Promise.allSettled([
          getDocs(fsQuery(collection(db, 'maintenance'), orderBy('createdAt', 'desc'), limit(300))),
          getDocs(fsQuery(collection(db, 'auto_alertas'), orderBy('createdAt', 'desc'), limit(200))),
          getDocs(fsQuery(collection(db, 'checklist_history'), limit(250))),
          getDocs(fsQuery(collection(db, 'works'), limit(200))),
        ])
          .then(([maintRes, alertRes, checkRes, worksRes]) => {
            if (maintRes.status === 'fulfilled') {
              setMaintenanceOrders(maintRes.value.docs.map(d => ({ id: d.id, ...d.data() })));
            }
            if (alertRes.status === 'fulfilled') {
              setAutoAlertas(alertRes.value.docs.map(d => ({ id: d.id, ...d.data() })));
            }
            if (checkRes.status === 'fulfilled') {
              setChecklists(checkRes.value.docs.map(d => ({ id: d.id, ...d.data() })));
            }
            if (worksRes.status === 'fulfilled') {
              setWorks(worksRes.value.docs.map(d => ({ id: d.id, ...d.data() })));
            }
          })
          .finally(() => setLoadingExtra(false));
      }

      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  const allResults = useMemo<SearchResultItem[]>(() => {
    const rawQ = query.trim();
    const q = rawQ.toLowerCase();
    const qNorm = normalizePlate(rawQ);
    const list: SearchResultItem[] = [];

    const matchesText = (...fields: unknown[]) =>
      fields.some(f => {
        if (f === undefined || f === null) return false;
        const s = Array.isArray(f) ? f.join(' ') : String(f);
        if (s.toLowerCase().includes(q)) return true;
        if (qNorm.length >= 2 && normalizePlate(s).includes(qNorm)) return true;
        return false;
      });

    if (!q) {
      SCREEN_SHORTCUTS.filter(s => hasAccess(s.path))
        .slice(0, 6)
        .forEach(s => {
          list.push({
            id: `screen-${s.path}`,
            category: 'screen',
            title: s.name,
            subtitle: 'Atalho de navegação rápida',
            icon: s.icon,
            path: s.path,
          });
        });

      if (hasAccess('/fleet')) {
        vehicles.slice(0, 3).forEach(v => {
          const cc = Array.isArray(v.costCenter) ? v.costCenter.join(', ') : (v.costCenter || 'Frota');
          list.push({
            id: `veh-${v.id}`,
            category: 'vehicle',
            title: v.plate || 'Sem Placa',
            subtitle: `${v.brand || ''} ${v.model || ''}`.trim() || 'Veículo',
            secondaryValue: cc,
            icon: 'local_shipping',
            path: `/fleet?vehicleId=${encodeURIComponent(v.id)}`,
            screenActions: [
              { label: 'Frota', path: `/fleet?vehicleId=${encodeURIComponent(v.id)}`, icon: 'local_shipping' },
              ...(hasAccess('/inspections')
                ? [{ label: 'Inspeções', path: `/inspections/${v.id}`, icon: 'fact_check' }]
                : []),
              ...(hasAccess('/fuel')
                ? [{ label: 'Combustível', path: `/fuel?search=${encodeURIComponent(v.plate || '')}`, icon: 'local_gas_station' }]
                : []),
            ],
            isSensitive: true,
          });
        });
      }

      if (hasAccess('/invoices')) {
        invoices.slice(0, 3).forEach(inv => {
          list.push({
            id: `inv-${inv.id}`,
            category: 'invoice',
            title: `NF ${inv.number || inv.id}`,
            subtitle: inv.issuerName || 'Emitente não informado',
            secondaryValue: inv.linkedVehicle ? `Placa ${inv.linkedVehicle}` : undefined,
            icon: 'receipt_long',
            path: `/invoices?invoiceId=${encodeURIComponent(inv.id)}`,
            screenLabel: 'Notas Fiscais',
            isSensitive: true,
          });
        });
      }

      return list;
    }

    // 1. Frota (Veículos) — com atalhos diretos para todas as telas onde o veículo aparece
    const matchedVehicles = vehicles.filter(v =>
      matchesText(v.plate, v.model, v.brand, v.costCenter, v.bodywork, v.renavam, v.chassis, v.observation, v.observations)
    );

    if (hasAccess('/fleet')) {
      matchedVehicles.slice(0, 6).forEach(v => {
        const plateNorm = normalizePlate(v.plate);
        const plateRaw = v.plate || '';
        const cc = Array.isArray(v.costCenter) ? v.costCenter.join(', ') : (v.costCenter || v.status || '');

        const fuelCount = plateNorm
          ? fuelRecords.filter(f => normalizePlate(f.vehiclePlate) === plateNorm).length
          : 0;
        const maintCount = plateNorm
          ? maintenanceOrders.filter(m => normalizePlate(m.plate) === plateNorm).length
          : 0;
        const invCount = plateNorm
          ? invoices.filter(inv => normalizePlate(inv.linkedVehicle).includes(plateNorm)).length
          : 0;
        const checkCount = plateNorm
          ? checklists.filter(c => normalizePlate(c.vehiclePlate) === plateNorm || c.vehicleId === v.id).length
          : 0;
        const alertCount = plateNorm
          ? autoAlertas.filter(a => normalizePlate(a.plate) === plateNorm || a.vehicleId === v.id).length
          : 0;

        const matchedCrlv = matchCrlvVehicle(v);

        const actions: ScreenBadgeAction[] = [
          { label: 'Frota', path: `/fleet?vehicleId=${encodeURIComponent(v.id)}`, icon: 'local_shipping' },
        ];
        if (hasAccess('/crlv')) {
          actions.push({ label: matchedCrlv ? 'CRLV PDF' : 'CRLV', path: `/crlv?search=${encodeURIComponent(plateRaw)}`, icon: 'description' });
        }
        if (hasAccess('/inspections')) {
          actions.push({ label: 'Inspeções', path: `/inspections/${v.id}`, icon: 'fact_check' });
        }
        if (hasAccess('/fuel') && fuelCount > 0) {
          actions.push({ label: 'Combustível', path: `/fuel?search=${encodeURIComponent(plateRaw)}`, icon: 'local_gas_station', count: fuelCount });
        }
        if (hasAccess('/maintenance') && maintCount > 0) {
          actions.push({ label: 'Manutenção', path: `/maintenance?search=${encodeURIComponent(plateRaw)}`, icon: 'build', count: maintCount });
        }
        if (hasAccess('/invoices') && invCount > 0) {
          actions.push({ label: 'Notas Fiscais', path: `/invoices?search=${encodeURIComponent(plateRaw)}`, icon: 'receipt_long', count: invCount });
        }
        if (hasAccess('/checklist') && checkCount > 0) {
          actions.push({ label: 'Checklist', path: `/checklist?vehicleId=${encodeURIComponent(v.id)}&vehiclePlate=${encodeURIComponent(plateRaw)}`, icon: 'checklist', count: checkCount });
        }
        if (hasAccess('/autoalerta-admin') && alertCount > 0) {
          actions.push({ label: 'AutoAlerta', path: `/autoalerta-admin?search=${encodeURIComponent(plateRaw)}`, icon: 'admin_panel_settings', count: alertCount });
        }
        if (hasAccess('/tracking')) {
          actions.push({ label: 'Rastreamento', path: `/tracking?vehicleId=${encodeURIComponent(v.id)}`, icon: 'map' });
        }

        list.push({
          id: `veh-${v.id}`,
          category: 'vehicle',
          title: v.plate || 'Sem Placa',
          subtitle: `${v.brand || ''} ${v.model || ''}`.trim() || 'Veículo',
          secondaryValue: cc,
          icon: 'local_shipping',
          path: `/fleet?vehicleId=${encodeURIComponent(v.id)}`,
          screenActions: actions,
          isSensitive: true,
        });
      });
    }

    // 1.5 CRLV Digital
    if (hasAccess('/crlv')) {
      const addedFileIds = new Set<string>();
      matchedVehicles.forEach(v => {
        const crlvFile = matchCrlvVehicle(v);
        if (crlvFile && !addedFileIds.has(crlvFile.id)) {
          addedFileIds.add(crlvFile.id);
          list.push({
            id: `crlv-veh-${v.id}`,
            category: 'crlv',
            title: `CRLV · ${v.plate || 'Sem Placa'}`,
            subtitle: crlvFile.name,
            secondaryValue: `${v.brand || ''} ${v.model || ''}`.trim() || undefined,
            icon: 'description',
            path: `/crlv?search=${encodeURIComponent(v.plate || crlvFile.name)}`,
            screenLabel: 'CRLV',
            isSensitive: true,
          });
        }
      });

      crlvFiles
        .filter(f => !addedFileIds.has(f.id) && matchesText(f.name))
        .slice(0, 4)
        .forEach(f => {
          list.push({
            id: `crlv-file-${f.id}`,
            category: 'crlv',
            title: f.name,
            subtitle: 'Documento CRLV na pasta do Google Drive',
            icon: 'description',
            path: `/crlv?search=${encodeURIComponent(f.name)}`,
            screenLabel: 'CRLV',
          });
        });
    }

    // 2. Inspeções (Veículos e Planos de Inspeção)
    if (hasAccess('/inspections')) {
      matchedVehicles.slice(0, 4).forEach(v => {
        const km = Number(v.currentKM || v.odometer || 0).toLocaleString('pt-BR');
        list.push({
          id: `insp-${v.id}`,
          category: 'inspection',
          title: `Inspeção · ${v.plate || 'Sem Placa'}`,
          subtitle: `${v.brand || ''} ${v.model || ''}`.trim() || 'Plano de Inspeção',
          secondaryValue: `KM ${km}`,
          icon: 'fact_check',
          path: `/inspections/${v.id}`,
          screenLabel: 'Inspeções',
          isSensitive: true,
        });
      });
    }

    // 3. Combustível (Abastecimentos)
    if (hasAccess('/fuel')) {
      const matchedFuel = fuelRecords.filter(r =>
        matchesText(
          r.vehiclePlate,
          r.vehicleModel,
          r.driverName,
          r.station,
          r.fuelType,
          r.workName,
          r.transactionId,
          r.rawData ? Object.values(r.rawData).join(' ') : ''
        )
      );

      matchedFuel.slice(0, 5).forEach(r => {
        const dateStr = r.date?.toDate ? r.date.toDate().toLocaleDateString('pt-BR') : '';
        const litersStr = r.liters ? `${Number(r.liters).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} L` : '';
        const valueStr = r.totalValue ? Number(r.totalValue).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '';
        list.push({
          id: `fuel-${r.id}`,
          category: 'fuel',
          title: `${r.vehiclePlate || 'Sem Placa'}${r.station ? ` · ${r.station}` : ''}`,
          subtitle: [r.driverName || 'Condutor não informado', r.fuelType].filter(Boolean).join(' · '),
          secondaryValue: [dateStr, litersStr, valueStr].filter(Boolean).join(' · '),
          icon: 'local_gas_station',
          path: `/fuel?search=${encodeURIComponent(r.vehiclePlate || r.driverName || rawQ)}`,
          screenLabel: 'Combustível',
          isSensitive: true,
        });
      });
    }

    // 4. Manutenção (Ordens de Serviço)
    if (hasAccess('/maintenance')) {
      const matchedMaint = maintenanceOrders.filter(os =>
        matchesText(os.plate, os.title, os.description, os.provider, os.obra, os.status, os.priority)
      );

      matchedMaint.slice(0, 5).forEach(os => {
        list.push({
          id: `maint-${os.id}`,
          category: 'maintenance',
          title: `${os.plate || 'Sem Placa'} · ${os.title || 'Ordem de Serviço'}`,
          subtitle: os.description || os.provider || 'Manutenção registrada',
          secondaryValue: [os.status, os.priority, os.obra].filter(Boolean).join(' · '),
          icon: 'build',
          path: `/maintenance?search=${encodeURIComponent(os.plate || os.title || rawQ)}`,
          screenLabel: 'Manutenção',
          isSensitive: true,
        });
      });
    }

    // 5. Notas Fiscais
    if (hasAccess('/invoices')) {
      const matchedInvoices = invoices.filter(inv =>
        matchesText(inv.number, inv.issuerName, inv.linkedVehicle, inv.issuerCNPJ, inv.key, inv.notes)
      );

      matchedInvoices.slice(0, 6).forEach(inv => {
        const formattedValue = Number(inv.value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        list.push({
          id: `inv-${inv.id}`,
          category: 'invoice',
          title: `NF ${inv.number || inv.id}`,
          subtitle: inv.issuerName || 'Emitente não informado',
          secondaryValue: [inv.linkedVehicle ? `Placa ${inv.linkedVehicle}` : '', formattedValue].filter(Boolean).join(' · '),
          icon: 'receipt_long',
          path: `/invoices?invoiceId=${encodeURIComponent(inv.id)}`,
          screenLabel: 'Notas Fiscais',
          isSensitive: true,
        });
      });
    }

    // 6. Motoristas
    if (hasAccess('/drivers')) {
      const matchedDrivers = drivers.filter(d =>
        matchesText(d.name, d.cpf, d.cnh, d.vehicleAssigned, d.workName)
      );

      matchedDrivers.slice(0, 5).forEach(d => {
        const assigned = Array.isArray(d.vehicleAssigned) ? d.vehicleAssigned.join(', ') : (d.vehicleAssigned || '');
        list.push({
          id: `drv-${d.id}`,
          category: 'driver',
          title: d.name || 'Motorista',
          subtitle: d.cpf ? `CPF ${d.cpf}` : 'Condutor cadastrado',
          secondaryValue: assigned ? `Veículo: ${assigned}` : d.status,
          icon: 'person',
          path: `/drivers?search=${encodeURIComponent(d.name || d.cpf || '')}`,
          screenLabel: 'Motoristas',
          isSensitive: true,
        });
      });
    }

    // 7. Gestão AutoAlerta
    if (hasAccess('/autoalerta-admin')) {
      const matchedAlerts = autoAlertas.filter(a =>
        matchesText(a.plate, a.driverName, a.number, a.observation, a.creatorName)
      );

      matchedAlerts.slice(0, 4).forEach(a => {
        const statusLabel = a.status === 'pending' ? 'Pendente' : a.status === 'os_generated' ? 'Tratado' : 'Ignorado';
        list.push({
          id: `alert-${a.id}`,
          category: 'autoalerta',
          title: `${a.number || 'AutoAlerta'} · ${a.plate || 'Sem Placa'}`,
          subtitle: a.observation || 'Ocorrência registrada',
          secondaryValue: [a.driverName, statusLabel].filter(Boolean).join(' · '),
          icon: 'admin_panel_settings',
          path: `/autoalerta-admin?search=${encodeURIComponent(a.plate || a.number || rawQ)}`,
          screenLabel: 'AutoAlerta',
          isSensitive: true,
        });
      });
    }

    // 8. Checklist Diário
    if (hasAccess('/checklist')) {
      const matchedChecklists = checklists.filter(c =>
        matchesText(c.vehiclePlate, c.driverName, c.date, c.vehicleModel)
      );

      matchedChecklists.slice(0, 4).forEach(c => {
        list.push({
          id: `chk-${c.id}`,
          category: 'checklist',
          title: `Checklist · ${c.vehiclePlate || 'Veículo'}`,
          subtitle: c.driverName ? `Condutor: ${c.driverName}` : 'Registro diário de checklist',
          secondaryValue: c.date || '',
          icon: 'checklist',
          path: c.vehicleId
            ? `/checklist?vehicleId=${encodeURIComponent(c.vehicleId)}&vehiclePlate=${encodeURIComponent(c.vehiclePlate || '')}`
            : `/inspections?search=${encodeURIComponent(c.vehiclePlate || rawQ)}`,
          screenLabel: 'Checklist',
          isSensitive: true,
        });
      });
    }

    // 9. Rastreamento
    if (hasAccess('/tracking')) {
      matchedVehicles.slice(0, 3).forEach(v => {
        list.push({
          id: `trk-${v.id}`,
          category: 'tracking',
          title: `Mapa GPS · ${v.plate || 'Sem Placa'}`,
          subtitle: `${v.brand || ''} ${v.model || ''}`.trim() || 'Localizar no rastreamento',
          secondaryValue: v.status || 'Rastreamento',
          icon: 'map',
          path: `/tracking?vehicleId=${encodeURIComponent(v.id)}`,
          screenLabel: 'Rastreamento',
          isSensitive: true,
        });
      });
    }

    // 10. Obras
    if (hasAccess('/works')) {
      const matchedWorks = works.filter(w => matchesText(w.name));
      matchedWorks.slice(0, 4).forEach(w => {
        list.push({
          id: `wrk-${w.id}`,
          category: 'work',
          title: w.name || 'Obra',
          subtitle: 'Centro de Custo / Obra cadastrada',
          icon: 'architecture',
          path: `/works?search=${encodeURIComponent(w.name || '')}`,
          screenLabel: 'Obras',
        });
      });
    }

    // 11. Telas e Módulos
    SCREEN_SHORTCUTS.filter(s =>
      hasAccess(s.path) &&
      (s.name.toLowerCase().includes(q) || s.keywords.includes(q))
    ).slice(0, 4).forEach(s => {
      list.push({
        id: `screen-${s.path}`,
        category: 'screen',
        title: s.name,
        subtitle: 'Abrir tela do sistema',
        icon: s.icon,
        path: s.path,
      });
    });

    return list;
  }, [query, vehicles, invoices, drivers, fuelRecords, maintenanceOrders, autoAlertas, checklists, works, crlvFiles, matchCrlvVehicle, isAdmin, allowedScreens]);

  const categoryCounts = useMemo(() => {
    const counts: Partial<Record<SearchCategory, number>> = {};
    allResults.forEach(item => {
      counts[item.category] = (counts[item.category] || 0) + 1;
    });
    return counts;
  }, [allResults]);

  const results = useMemo(() => {
    if (activeCategory === 'all') return allResults;
    return allResults.filter(item => item.category === activeCategory);
  }, [allResults, activeCategory]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, activeCategory, results.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(prev => (results.length > 0 ? (prev + 1) % results.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(prev => (results.length > 0 ? (prev - 1 + results.length) % results.length : 0));
      } else if (e.key === 'Enter' && results[selectedIndex]) {
        e.preventDefault();
        onNavigate(results[selectedIndex].path);
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, results, selectedIndex, onNavigate, onClose]);

  useEffect(() => {
    if (!listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-index="${selectedIndex}"]`) as HTMLElement | null;
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  if (!isOpen) return null;

  const handleSelect = (path: string) => {
    onNavigate(path);
    onClose();
  };

  const availableCategories = (Object.keys(categoryCounts) as SearchCategory[]);

  return (
    <div
      className="fixed inset-0 z-[3000] flex items-start justify-center pt-[8vh] px-4 bg-black/55 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-surface-container-lowest border border-outline-variant rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh] animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Busca Global Rápida"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-outline-variant bg-surface-container-low">
          <span className="material-symbols-outlined text-primary text-[22px]">search</span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveCategory('all');
            }}
            placeholder="Buscar placa, NF, motorista, combustível, OS, alerta ou módulo..."
            className="flex-1 bg-transparent text-sm md:text-base text-on-surface placeholder:text-on-surface-variant/70 outline-none"
          />
          {loadingExtra && (
            <span className="material-symbols-outlined animate-spin text-[18px] text-primary" title="Carregando módulos...">
              progress_activity
            </span>
          )}
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setActiveCategory('all');
              }}
              className="p-1 text-on-surface-variant hover:text-on-surface rounded-lg hover:bg-surface-container transition-colors"
              title="Limpar busca"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          )}
          <kbd className="hidden sm:inline-flex items-center px-2 py-0.5 text-[11px] font-semibold text-on-surface-variant bg-surface-container border border-outline-variant rounded">
            ESC
          </kbd>
        </div>

        {query.trim() && availableCategories.length > 1 && (
          <div className="px-4 py-2 border-b border-outline-variant/60 bg-surface-container-low/50 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveCategory('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
                activeCategory === 'all'
                  ? 'bg-primary text-on-primary shadow-sm'
                  : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Todos ({allResults.length})
            </button>
            {availableCategories.map(cat => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  activeCategory === cat
                    ? 'bg-primary text-on-primary shadow-sm'
                    : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {CATEGORY_SHORT_LABELS[cat]} ({categoryCounts[cat]})
              </button>
            ))}
          </div>
        )}

        <div ref={listRef} className="flex-1 overflow-y-auto divide-y divide-outline-variant/20">
          {results.length === 0 ? (
            <div className="py-12 px-6 text-center">
              <span className="material-symbols-outlined text-[40px] text-on-surface-variant/40 mb-2 block">search_off</span>
              <p className="text-sm font-semibold text-on-surface">Nenhum registro encontrado para "{query}"</p>
              <p className="text-xs text-on-surface-variant mt-1">
                A busca varre Frota, CRLV, Inspeções, Combustível, Manutenção, Notas Fiscais, Motoristas, AutoAlerta, Checklist, Rastreamento e Obras.
              </p>
            </div>
          ) : (
            results.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              const showGroupHeader = idx === 0 || results[idx - 1].category !== item.category;

              return (
                <React.Fragment key={item.id}>
                  {showGroupHeader && (
                    <div className="px-4 py-1.5 bg-surface-container-low/70 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant flex items-center justify-between">
                      <span>{CATEGORY_LABELS[item.category]}</span>
                    </div>
                  )}
                  <div
                    data-index={idx}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => handleSelect(item.path)}
                    className={`px-4 py-3 flex flex-col gap-2.5 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-primary/10 text-on-surface'
                        : 'hover:bg-surface-container-low text-on-surface'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          isSelected ? 'bg-primary text-on-primary' : 'bg-surface-container text-primary'
                        }`}>
                          <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold truncate tabular-nums">
                              {item.isSensitive ? <PrivateValue value={item.title} /> : item.title}
                            </span>
                            {item.secondaryValue && (
                              <span className="text-xs text-on-surface-variant truncate tabular-nums">
                                · {item.isSensitive ? <PrivateValue value={item.secondaryValue} /> : item.secondaryValue}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-on-surface-variant truncate">
                            {item.isSensitive ? <PrivateValue value={item.subtitle} /> : item.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {item.screenLabel && (
                          <span className="hidden sm:inline-flex px-2 py-0.5 text-[11px] font-medium rounded-md border border-outline-variant bg-surface-container text-on-surface-variant">
                            {item.screenLabel}
                          </span>
                        )}
                        <span className="material-symbols-outlined text-[18px] text-on-surface-variant">
                          arrow_forward
                        </span>
                      </div>
                    </div>

                    {item.screenActions && item.screenActions.length > 0 && (
                      <div className="pl-12 flex flex-wrap items-center gap-1.5">
                        {item.screenActions.map((act) => (
                          <button
                            key={act.label}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelect(act.path);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border border-outline-variant bg-surface-container-lowest hover:bg-primary hover:text-on-primary hover:border-primary transition-colors text-on-surface-variant"
                          >
                            <span className="material-symbols-outlined text-[13px]">{act.icon}</span>
                            <span>{act.label}</span>
                            {typeof act.count === 'number' && act.count > 0 && (
                              <span className="opacity-75 tabular-nums">({act.count})</span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-outline-variant bg-surface-container-low flex items-center justify-between text-[11px] text-on-surface-variant">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-surface-container border border-outline-variant rounded font-semibold">↑↓</kbd>
              Navegar
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-surface-container border border-outline-variant rounded font-semibold">Enter</kbd>
              Abrir
            </span>
          </div>
          <span className="tabular-nums">{results.length} resultado(s)</span>
        </div>
      </div>
    </div>
  );
}
