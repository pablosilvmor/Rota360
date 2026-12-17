import { useState, useEffect } from 'react';
import { UserData, useAuth } from '../contexts/AuthContext';
import { useSearchParams } from 'react-router';
import { AddVehicle } from './AddVehicle';
import { VehicleDetails } from './VehicleDetails';
import { ConfirmModal } from '../components/ConfirmModal';
import { motion, AnimatePresence } from 'framer-motion';
import { db, OperationType, handleFirestoreError } from '../lib/firebase';
import { collection, onSnapshot, query, orderBy, deleteDoc, doc } from 'firebase/firestore';
import { auditDelete } from '../lib/audit';
import { SearchableSelect } from '../components/SearchableSelect';
import { useLocalStorageState } from '../hooks/useLocalStorageState';
import { PrivateValue } from '../contexts/PrivacyContext';
import { SavedFiltersBar } from '../components/SavedFiltersBar';
import { BulkDocumentationModal } from '../components/BulkDocumentationModal';
import { getDocumentationStatusInfo } from '../lib/documentationStatus';

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.1
    }
  }
};

const itemVariants = {
  hidden: { y: 20, opacity: 0 },
  visible: {
    y: 0,
    opacity: 1,
    transition: { type: 'spring' as const, stiffness: 300, damping: 24 }
  }
};

export function Fleet() {
  const { userData } = useAuth();
  const isAdmin = userData?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdding = searchParams.get('add') === 'true';
  const editingVehicleId = searchParams.get('editId');
  const selectedVehicleId = searchParams.get('vehicleId');

  const [vehicles, setVehicles] = useState<any[]>([]);
  const [works, setWorks] = useState<any[]>([]);
  const [statuses, setStatuses] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [vehicleToDelete, setVehicleToDelete] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useLocalStorageState('fleet_searchTerm', '');
  const [filterWork, setFilterWork] = useLocalStorageState<string[]>('fleet_filterWorkArr', []);
  const [filterStatus, setFilterStatus] = useLocalStorageState<string[]>('fleet_filterStatusArr', []);
  const [viewMode, setViewMode] = useLocalStorageState<'grid' | 'list'>('fleet_viewMode', 'grid');
  const [isBulkDocModalOpen, setIsBulkDocModalOpen] = useState(false);

  const [sortField, setSortField] = useLocalStorageState<string>('fleet_sortField', '');
  const [sortOrder, setSortOrder] = useLocalStorageState<'asc' | 'desc'>('fleet_sortOrder', 'asc');
  const docAlertCount = vehicles.filter(v => getDocumentationStatusInfo(v).state !== 'valid').length;
  const canManageDocs = isAdmin || userData?.role === 'gestor';

  const editingVehicle = vehicles.find(v => v.id === editingVehicleId) || null;
  const selectedVehicle = vehicles.find(v => v.id === selectedVehicleId) || null;
  const assignedDrivers = drivers.filter(d => Array.isArray(d.vehicleAssigned) ? d.vehicleAssigned.includes(selectedVehicle?.plate) : d.vehicleAssigned === selectedVehicle?.plate);
  const assignedDriver = assignedDrivers[0] || null; // For backward compatibility with VehicleDetails if it only takes one

  const urlSearch = searchParams.get('search');
  useEffect(() => {
    if (urlSearch !== null) {
      setSearchTerm(urlSearch);
    }
  }, [urlSearch]);

  useEffect(() => {
    // Listen to vehicles
    const qVehicles = query(collection(db, 'vehicles'), orderBy('createdAt', 'desc'));
    const unsubscribeVehicles = onSnapshot(qVehicles, (snapshot) => {
      const seenPlates = new Set();
      const vehiclesData = snapshot.docs
        .map(doc => ({
          ...doc.data(),
          id: doc.id
        } as any))
        .filter(v => {
          const plate = (v.plate || '').toUpperCase().trim();
          if (!plate) return true;
          if (seenPlates.has(plate)) return false;
          seenPlates.add(plate);
          return true;
        });
      setVehicles(vehiclesData);
      setLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'vehicles');
      setLoading(false);
    });

    // Listen to works
    const qWorks = query(collection(db, 'works'), orderBy('name', 'asc'));
    const unsubscribeWorks = onSnapshot(qWorks, (snapshot) => {
      const worksData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setWorks(worksData);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'works');
    });

    // Listen to statuses
    const qStatuses = query(collection(db, 'statuses'), orderBy('name', 'asc'));
    const unsubscribeStatuses = onSnapshot(qStatuses, (snapshot) => {
      const statusesData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setStatuses(statusesData);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'statuses');
    });

    // Listen to drivers
    const qDrivers = query(collection(db, 'drivers'));
    const unsubscribeDrivers = onSnapshot(qDrivers, (snapshot) => {
      setDrivers(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
    }, error => {
      handleFirestoreError(error, OperationType.LIST, 'drivers');
    });

    return () => {
      unsubscribeVehicles();
      unsubscribeWorks();
      unsubscribeStatuses();
      unsubscribeDrivers();
    };
  }, []);

  const getAverageAge = (list = vehicles) => {
    if (list.length === 0) return '--';
    const currentYear = new Date().getFullYear();
    const totalAge = list.reduce((acc, v) => {
      const year = v.modelYear ? parseInt(v.modelYear) : currentYear;
      return acc + (currentYear - year);
    }, 0);
    const avg = totalAge / list.length;
    return avg.toFixed(1).replace('.', ',');
  };

  const confirmDelete = async () => {
    if (!vehicleToDelete) return;
    try {
      await auditDelete('vehicles', vehicleToDelete, 'Geral');
      setVehicleToDelete(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'vehicles');
    }
  };

  const handleDelete = (vehicleId: string) => {
    setVehicleToDelete(vehicleId);
  };

  let filteredVehicles = vehicles.filter(v => {
    const matchesSearch = searchTerm === '' || 
      (v.plate || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (v.brand || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (v.model || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (v.bodywork || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (v.observations || '').toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesWork = !filterWork || filterWork.length === 0 || filterWork.includes('') || filterWork.includes('Todas as Obras') || (Array.isArray(v.costCenter) ? v.costCenter.some((cc: string) => filterWork.includes(cc)) : filterWork.includes(v.costCenter));
    const matchesStatus = !filterStatus || filterStatus.length === 0 || filterStatus.includes('') || filterStatus.includes('Todos os Status') || filterStatus.includes(v.status);

    return matchesSearch && matchesWork && matchesStatus;
  });

  if (sortField) {
    filteredVehicles.sort((a, b) => {
      let valA = a[sortField] || '';
      let valB = b[sortField] || '';
      
      if (typeof valA === 'string') valA = valA.toLowerCase();
      if (typeof valB === 'string') valB = valB.toLowerCase();

      if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
      return 0;
    });
  }

  if (isAdding || editingVehicle) {
    return <AddVehicle vehicleToEdit={editingVehicle} onCancel={() => setSearchParams({})} onSave={() => setSearchParams({})} />;
  }

  if (selectedVehicle) {
    return <VehicleDetails 
      vehicle={selectedVehicle} 
      assignedDrivers={assignedDrivers}
      allDrivers={drivers}
      works={works}
      onBack={() => setSearchParams({})} 
      onDelete={() => {
        handleDelete(selectedVehicle.id);
        setSearchParams({});
      }}
      onEdit={() => {
        setSearchParams({ editId: selectedVehicle.id });
      }} 
    />;
  }

  return (
    <motion.div 
      className="max-w-[1440px] mx-auto pb-10"
      initial="hidden"
      animate="visible"
      variants={containerVariants}
    >
      <ConfirmModal 
        isOpen={!!vehicleToDelete}
        title="Excluir veículo"
        message="Tem certeza que deseja excluir este veículo? Esta ação não pode ser desfeita."
        onConfirm={confirmDelete}
        onCancel={() => setVehicleToDelete(null)}
        confirmLabel="Excluir"
      />
      <BulkDocumentationModal
        isOpen={isBulkDocModalOpen}
        onClose={() => setIsBulkDocModalOpen(false)}
        vehicles={vehicles}
        works={works}
      />
      <motion.div className="flex flex-col md:flex-row md:items-end justify-between mb-8 gap-4" variants={itemVariants}>
        <div>
          <h2 className="text-[32px] font-semibold text-primary mb-2">Inventário da Frota</h2>
          <p className="text-base text-on-surface-variant">Supervisione e gerencie seus ativos operacionais com inteligência de precisão.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canManageDocs && (
            <button
              onClick={() => setIsBulkDocModalOpen(true)}
              className="px-4 py-2.5 bg-surface-container-lowest border border-outline-variant text-on-surface rounded-lg hover:bg-surface-container transition-all active:scale-95 flex items-center gap-2 shadow-sm font-semibold text-sm"
              title="Atualizar Exercício e Status de Documentação em Massa"
            >
              <span className="material-symbols-outlined text-[20px] text-primary">verified_user</span>
              <span>Atualizar Documentação</span>
              {docAlertCount > 0 && (
                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 tabular-nums">
                  {docAlertCount}
                </span>
              )}
            </button>
          )}
          {isAdmin && (
            <button onClick={() => setSearchParams({ add: 'true' })} className="px-5 py-2.5 bg-primary text-on-primary rounded-lg hover:opacity-90 transition-all active:scale-95 flex items-center gap-2 shadow-lg font-semibold text-sm">
              <span className="material-symbols-outlined text-[20px]">add</span>
              Adicionar Veículo
            </button>
          )}
        </div>
      </motion.div>

      <motion.div className="bg-white dark:bg-surface-container rounded-2xl p-6 mb-10 shadow-sm flex flex-wrap items-center gap-8 border border-outline-variant/50 relative z-50" variants={itemVariants}>
        <div className="flex-1 min-w-[250px]">
          <label className="block text-sm font-semibold text-on-surface-variant mb-2">Pesquisar</label>
          <div className="relative group">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant">search</span>
            <input
              type="text"
              placeholder="Placa, modelo, observações..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onFocus={(e) => e.target.select()}
              className="w-full !bg-white dark:!bg-white border border-outline-variant rounded-xl pl-10 pr-10 py-2.5 text-sm focus:ring-2 focus:ring-primary outline-none transition-all shadow-sm text-slate-800 dark:text-slate-800"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container rounded-full transition-colors"
                title="Limpar pesquisa"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            )}
          </div>
        </div>
        <div className="flex-1 min-w-[200px]">
          <SearchableSelect 
            label="Obra"
            placeholder="Todas as Obras"
            multiple={true}
            forceLightBg={true}
            options={[
              ...works.map(work => ({ value: work.name, label: work.name }))
            ]}
            value={filterWork}
            onChange={(val) => setFilterWork(val)}
          />
        </div>
        <div className="flex-1 min-w-[200px]">
          <SearchableSelect 
            label="Status"
            placeholder="Todos os Status"
            multiple={true}
            forceLightBg={true}
            options={[
              { value: 'Ativo', label: 'Ativo' },
              { value: 'Inativo', label: 'Inativo' },
              { value: 'Em Manutenção', label: 'Em Manutenção' },
              ...statuses
                .filter(s => s.name !== 'Ativo' && s.name !== 'Inativo' && s.name !== 'Em Manutenção')
                .map(s => ({ value: s.name, label: s.name }))
            ]}
            value={filterStatus}
            onChange={(val) => setFilterStatus(val)}
          />
        </div>
        
        <div className="flex-1 min-w-[200px] flex items-end gap-2">
          <div className="flex-1">
            <SearchableSelect 
              label="Ordenar por"
              placeholder="Padrão"
              multiple={false}
              forceLightBg={true}
              options={[
                { value: 'modelYear', label: 'Ano do Modelo' },
                { value: 'color', label: 'Cor do Veículo' },
                { value: 'bodywork', label: 'Espécie / Tipo' },
                { value: 'exerciceYear', label: 'Exercício' },
                { value: 'brand', label: 'Marca' },
                { value: 'model', label: 'Modelo' },
                { value: 'plate', label: 'Placa' },
                { value: 'fuelType', label: 'Tipo de Combustível' }
              ]}
              value={sortField}
              onChange={(val) => setSortField(val as string)}
            />
          </div>
          {sortField && (
            <button
              onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
              className="h-[42px] px-3 flex items-center justify-center bg-white border border-outline-variant rounded-xl text-on-surface-variant hover:bg-surface-container transition-colors"
              title={sortOrder === 'asc' ? 'Ordem Crescente' : 'Ordem Decrescente'}
            >
              <span className="material-symbols-outlined text-[20px]">
                {sortOrder === 'asc' ? 'arrow_upward' : 'arrow_downward'}
              </span>
            </button>
          )}
        </div>
        
        {/* Filtros Salvos por Usuário */}
        <div className="w-full">
          <SavedFiltersBar
            scope="fleet"
            currentFilters={{
              searchTerm,
              filterWork,
              filterStatus,
              sortField,
              sortOrder,
            }}
            onApplyFilter={(f) => {
              setSearchTerm(f.searchTerm || '');
              setFilterWork(Array.isArray(f.filterWork) ? f.filterWork : []);
              setFilterStatus(Array.isArray(f.filterStatus) ? f.filterStatus : []);
              setSortField(f.sortField || '');
              setSortOrder(f.sortOrder === 'desc' ? 'desc' : 'asc');
            }}
            quickSuggestions={[
              {
                label: 'Apenas Ativos',
                filters: { searchTerm: '', filterWork: [], filterStatus: ['Ativo'], sortField: 'plate', sortOrder: 'asc' },
              },
              {
                label: 'Em Manutenção',
                filters: { searchTerm: '', filterWork: [], filterStatus: ['Em Manutenção'], sortField: 'plate', sortOrder: 'asc' },
              },
            ]}
            placeholder="Ex: Veículos da Obra X"
          />
        </div>

        {/* Contadores por Centro de Custo */}
        <div className="w-full mt-4 pt-4 border-t border-outline-variant/30 flex flex-wrap gap-2">
            {Object.entries(
              filteredVehicles.reduce((acc: Record<string, number>, v) => {
                const ccs = Array.isArray(v.costCenter) ? v.costCenter : [v.costCenter];
                ccs.forEach((cc: any) => {
                  if (!cc) return;
                  const cleanCC = String(cc).replace(/logística - região sul/gi, '').trim() || 'Geral';
                  acc[cleanCC] = (acc[cleanCC] || 0) + 1;
                });
                return acc;
              }, {} as Record<string, number>)
            )
            .sort((a, b) => (b[1] as number) - (a[1] as number))
            .map(([cc, count]) => (
              <div key={cc} className="flex items-center gap-1.5 px-3 py-1 bg-surface-container-high rounded-full border border-outline-variant/50 shadow-sm animate-in fade-in zoom-in duration-300">
                 <span className="text-[10px] font-bold text-primary uppercase tracking-tight">{cc}</span>
                 <span className="w-5 h-5 flex items-center justify-center bg-primary text-on-primary rounded-full text-[10px] font-bold">{count as React.ReactNode}</span>
              </div>
            ))}
        </div>
        
        <div className="flex items-center gap-4 pt-6">
          {(searchTerm || filterWork.length > 0 || filterStatus.length > 0 || sortField) && (
            <button 
              onClick={() => { setSearchTerm(''); setFilterWork([]); setFilterStatus([]); setSortField(''); setSortOrder('asc'); }}
              className="flex items-center gap-1.5 text-xs font-bold text-on-surface-variant dark:text-on-surface/60 hover:text-primary dark:hover:text-blue-400 transition-colors uppercase tracking-widest px-3 py-1.5 rounded-full hover:bg-surface-container-low dark:hover:bg-white/5"
            >
              LIMPAR FILTRO
              <span className="material-symbols-outlined text-[14px]">filter_alt_off</span>
            </button>
          )}
          <div className="flex items-center gap-2">
            <button 
              onClick={() => setViewMode('grid')}
              className={`p-2 rounded-lg transition-colors ${viewMode === 'grid' ? 'text-primary bg-secondary-container' : 'text-on-surface-variant hover:bg-surface-container'}`}
            >
              <span className="material-symbols-outlined">grid_view</span>
            </button>
            <button 
              onClick={() => setViewMode('list')}
              className={`p-2 rounded-lg transition-colors ${viewMode === 'list' ? 'text-primary bg-secondary-container' : 'text-on-surface-variant hover:bg-surface-container'}`}
            >
              <span className="material-symbols-outlined">list</span>
            </button>
          </div>
        </div>
      </motion.div>

      <motion.div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-12" variants={containerVariants}>
        <motion.div variants={itemVariants} className="bg-surface-container-lowest border border-outline-variant rounded-xl p-6 shadow-sm hover:-translate-y-1 transition-transform duration-300">
          <p className="font-semibold text-sm text-on-surface-variant mb-1 uppercase tracking-widest">Frota Filtrada</p>
          <p className="font-bold text-[48px] text-primary leading-[1.2] tracking-[-0.02em]">{filteredVehicles.length}</p>
        </motion.div>
        <motion.div variants={itemVariants} className="bg-surface-container-lowest border border-outline-variant rounded-xl p-6 shadow-sm hover:-translate-y-1 transition-transform duration-300">
          <p className="font-semibold text-sm text-on-surface-variant mb-1 uppercase tracking-widest">Em Operação (Filtro)</p>
          <p className="font-bold text-[48px] text-primary leading-[1.2] tracking-[-0.02em]">{filteredVehicles.filter(v => v.status === 'Ativo').length}</p>
        </motion.div>
        <motion.div variants={itemVariants} className="bg-surface-container-lowest border border-outline-variant rounded-xl p-6 shadow-sm hover:-translate-y-1 transition-transform duration-300">
          <p className="font-semibold text-sm text-on-surface-variant mb-1 uppercase tracking-widest">Manutenção (Filtro)</p>
          <p className="font-bold text-[48px] text-error leading-[1.2] tracking-[-0.02em]">{filteredVehicles.filter(v => v.status === 'Em Manutenção').length}</p>
        </motion.div>
        <motion.div variants={itemVariants} className="bg-surface-container-lowest border border-outline-variant rounded-xl p-6 shadow-sm hover:-translate-y-1 transition-transform duration-300">
          <p className="font-semibold text-sm text-on-surface-variant mb-1 uppercase tracking-widest">Idade Média (Filtro)</p>
          <p className="font-bold text-[48px] text-primary leading-[1.2] tracking-[-0.02em]">{getAverageAge(filteredVehicles)} <span className="text-[24px]">anos</span></p>
        </motion.div>
      </motion.div>

      <motion.div className={viewMode === 'grid' ? "grid grid-cols-1 md:grid-cols-3 gap-8" : "flex flex-col gap-4"} variants={containerVariants}>
        {loading ? (
          <div className="col-span-full flex justify-center py-20">
            <span className="material-symbols-outlined animate-spin text-4xl text-primary">progress_activity</span>
          </div>
        ) : filteredVehicles.length === 0 ? (
          <div className="col-span-full py-20 text-center bg-surface-container-low rounded-2xl border-2 border-dashed border-outline-variant">
            <span className="material-symbols-outlined text-6xl text-on-surface-variant mb-4">local_shipping</span>
            <p className="text-xl font-bold text-on-surface">Nenhum veículo encontrado</p>
            <p className="text-on-surface-variant mt-2">Tente ajustar seus filtros ou cadastre um novo veículo.</p>
            {!searchTerm && !filterWork && !filterStatus && (
              <button 
                onClick={() => setSearchParams({ add: 'true' })}
                className="mt-6 px-6 py-2 bg-primary text-on-primary rounded-lg font-bold"
              >
                Cadastrar Primeiro Veículo
              </button>
            )}
          </div>
        ) : (
          <AnimatePresence>
            {viewMode === 'list' && filteredVehicles.length > 0 ? (
              <div className="bg-white dark:bg-surface-container border border-outline-variant rounded-2xl shadow-sm overflow-x-auto w-full">
                <table className="w-full text-left min-w-[800px]">
                  <thead>
                    <tr className="bg-surface-container-low border-b border-outline-variant text-[12px] font-bold text-on-surface-variant uppercase tracking-wider">
                      <th className="px-6 py-4">Veículo</th>
                      <th className="px-6 py-4">Placa</th>
                      <th className="px-6 py-4">Obra / CC</th>
                      <th className="px-6 py-4">KM Atual</th>
                      <th className="px-6 py-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {filteredVehicles.map((vehicle) => (
                      <tr 
                        key={vehicle.id} 
                        onClick={() => setSearchParams({ vehicleId: vehicle.id })}
                        className="hover:bg-surface-container-low transition-colors cursor-pointer group"
                      >
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <img src={vehicle.imageUrl || "https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&q=80&w=100"} alt="Veículo" className="w-10 h-10 rounded-lg object-cover" />
                            <div>
                              <div className="text-sm font-bold text-on-surface">{vehicle.model}</div>
                              <div className="text-[10px] text-on-surface-variant uppercase">{vehicle.brand} • {vehicle.modelYear}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="font-bold whitespace-nowrap"><PrivateValue value={vehicle.plate} /></span>
                        </td>
                        <td className="px-6 py-4 text-sm font-bold text-on-surface-variant uppercase">
                          {(Array.isArray(vehicle.costCenter) ? vehicle.costCenter : [vehicle.costCenter])
                            .map(v => String(v || '').replace(/logística - região sul/gi, '').replace(/logístic a - região sul/gi, '').replace(/,? ?$/, '').trim())
                            .filter(Boolean)
                            .join(', ') || 'N/D'}
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex flex-col">
                            <span className="font-mono text-primary font-bold">{(vehicle.currentKM || vehicle.odometer || 0).toLocaleString()}</span>
                            {vehicle.lastSyncCheck && (
                              <span className="text-[9px] text-primary/60 font-medium">Atu: {new Date(vehicle.lastSyncCheck).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className={`px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider shadow-sm ${
                            vehicle.status === 'Ativo' ? 'bg-primary-fixed text-on-primary-fixed' : 
                            vehicle.status === 'Em Manutenção' ? 'bg-warning-container text-on-warning-container' : 
                            'bg-error-container text-on-error-container'
                          }`}>
                            {vehicle.status || 'Ativo'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : filteredVehicles.map((vehicle, index) => (
              <motion.div 
                key={`card-${vehicle.id}`}
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                variants={itemVariants} 
                onClick={() => setSearchParams({ vehicleId: vehicle.id })}
                className="!bg-white dark:!bg-white border border-outline-variant rounded-2xl overflow-hidden shadow-sm hover:shadow-lg transition-all duration-300 group cursor-pointer flex flex-col relative h-full"
              >
                {/* Status Badge (Top Right) */}
                {vehicle.status === 'Inativo' && (
                  <div className="absolute top-4 right-4 z-20">
                    <span className="px-2 py-1 bg-error/5 text-error border border-error/20 rounded text-[10px] font-bold uppercase tracking-widest leading-none">
                      INATIVO
                    </span>
                  </div>
                )}

                {/* Image Area (Top) */}
                <div className="relative h-48 overflow-hidden bg-white flex items-center justify-center border-b border-outline-variant/10">
                  <img 
                    className="max-w-[85%] max-h-[85%] object-contain transition-transform duration-500 group-hover:scale-110" 
                    src={vehicle.imageUrl || "https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&q=80&w=800"} 
                    alt={vehicle.model} 
                  />
                </div>

                <div className="p-6 flex-1 flex flex-col">
                  {/* Identification Section */}
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <h3 className="font-bold text-[28px] text-primary leading-none mb-1">
                        <PrivateValue value={vehicle.plate} />
                      </h3>
                      <p className="text-sm font-bold text-slate-700 dark:text-slate-700 uppercase tracking-tight">{vehicle.brand} {vehicle.model}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-500 font-bold uppercase tracking-widest mt-0.5 whitespace-nowrap overflow-hidden text-ellipsis max-w-[200px]">{vehicle.bodywork || 'ABERTA/MECANISMO OPERACIONAL'}</p>
                    </div>

                    <div className="relative group/menu">
                      <button 
                        onClick={(e) => { e.stopPropagation(); }} 
                        className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-500 dark:text-slate-500"
                      >
                        <span className="material-symbols-outlined font-bold">more_vert</span>
                      </button>
                      <div className="absolute right-0 top-full mt-1 bg-white dark:bg-white border border-outline-variant rounded-lg shadow-xl py-2 w-40 z-30 opacity-0 invisible group-hover/menu:opacity-100 group-hover/menu:visible transition-all">
                        {isAdmin ? (
                          <>
                            <button 
                              onClick={(e) => { e.stopPropagation(); setSearchParams({ editId: vehicle.id }); }} 
                              className="w-full text-left px-4 py-2 hover:bg-slate-100 text-sm font-bold transition-colors text-slate-700 dark:text-slate-700 flex items-center gap-2"
                            >
                              <span className="material-symbols-outlined text-[18px]">edit</span>
                              Editar
                            </button>
                            <button 
                              onClick={(e) => { e.stopPropagation(); handleDelete(vehicle.id); }} 
                              className="w-full text-left px-4 py-2 hover:bg-slate-100 text-sm font-bold text-error transition-colors flex items-center gap-2"
                            >
                              <span className="material-symbols-outlined text-[18px]">delete</span>
                              Excluir
                            </button>
                          </>
                        ) : (
                          <div className="px-4 py-2 text-[10px] text-slate-500 dark:text-slate-500 font-bold uppercase italic">
                            Apenas Administradores
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Work Badge Section */}
                  <div className="mb-6">
                    <div className="flex items-center gap-1.5 px-3 py-1.5 bg-primary/5 text-primary border border-primary/20 rounded-lg w-fit shadow-sm">
                      <span className="material-symbols-outlined text-[18px]">domain</span>
                      <span className="text-[11px] font-bold uppercase tracking-tight">
                        {(Array.isArray(vehicle.costCenter) ? vehicle.costCenter : [vehicle.costCenter])
                          .map(v => String(v || '').replace(/logística - região sul/gi, '').trim())
                          .filter(Boolean)
                          .join(', ') || 'NÃO ATRIBUÍDO'}
                      </span>
                    </div>
                  </div>

                  {/* Footer Stats Grid */}
                  <div className="grid grid-cols-2 gap-4 mt-auto pt-6 border-t border-outline-variant/30">
                    <div className="flex flex-col">
                      <p className="text-[9px] text-slate-500 dark:text-slate-500 uppercase font-extrabold tracking-[0.1em] mb-1.5 opacity-60">Odômetro Atual</p>
                      <p className="font-bold text-lg text-slate-800 dark:text-slate-800 leading-none">
                        {(vehicle.currentKM || vehicle.odometer || 0).toLocaleString()} <span className="text-[10px] ml-0.5 font-bold">KM</span>
                      </p>
                      {vehicle.lastSyncCheck && (
                        <p className="text-[8px] text-primary font-bold opacity-70 mt-2 uppercase tracking-tighter flex items-center gap-1">
                          <span className="material-symbols-outlined text-[10px]">sync</span>
                          Atu: {new Date(vehicle.lastSyncCheck).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col">
                      <p className="text-[9px] text-slate-500 dark:text-slate-500 uppercase font-extrabold tracking-[0.1em] mb-1.5 opacity-60">Próximo Serviço</p>
                      <p className="font-bold text-lg text-slate-800 dark:text-slate-800 leading-none">
                        {(vehicle.nextServiceKm || 10000).toLocaleString()} <span className="text-[10px] ml-0.5 font-bold">KM</span>
                      </p>
                    </div>
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </motion.div>

      {vehicles.length > 0 && (
        <motion.div className="mt-16 bg-white dark:bg-surface-container border border-outline-variant rounded-2xl shadow-sm overflow-hidden" variants={itemVariants}>
          <div className="p-6 border-b border-outline-variant bg-surface-container-low">
            <h4 className="text-sm font-semibold text-on-surface uppercase tracking-widest">Inventário de Veículos</h4>
          </div>
          <div className="overflow-x-auto w-full">
            <table className="w-full text-left border-collapse min-w-[800px]">
              <thead>
                <tr className="bg-surface-container-low/50 border-b border-outline-variant">
                  <th className="px-6 py-4 text-sm font-semibold text-on-surface-variant">PLACA</th>
                  <th className="px-6 py-4 text-sm font-semibold text-on-surface-variant">MODELO</th>
                  <th className="px-6 py-4 text-sm font-semibold text-on-surface-variant">ESPÉCIE / TIPO</th>
                  <th className="px-6 py-4 text-sm font-semibold text-on-surface-variant">OBRA</th>
                  <th className="px-6 py-4 text-sm font-semibold text-on-surface-variant text-right">AÇÕES</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/20">
                {filteredVehicles.map((vehicle) => (
                  <tr key={`table-${vehicle.id}`} className="hover:bg-surface-container transition-colors group">
                    <td className="px-6 py-4"><span className="text-sm font-semibold text-primary"><PrivateValue value={vehicle.plate} /></span></td>
                    <td className="px-6 py-4 text-sm font-medium">{vehicle.brand} {vehicle.model}</td>
                    <td className="px-6 py-4 text-sm uppercase">{vehicle.bodywork || '-'}</td>
                    <td className="px-6 py-4 text-sm">
                      <div className="flex items-center gap-1 text-on-surface-variant bg-surface-container w-fit px-2 py-0.5 rounded">
                        <span className="material-symbols-outlined text-[14px]">domain</span>
                        <span className="text-xs font-semibold">{(Array.isArray(vehicle.costCenter) ? vehicle.costCenter : [vehicle.costCenter])
                            .map(v => String(v || '').replace(/logística - região sul/gi, '').replace(/logístic a - região sul/gi, '').replace(/,? ?$/, '').trim())
                            .filter(Boolean)
                            .join(', ') || 'Não atribuída'}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button onClick={(e) => { e.stopPropagation(); setSearchParams({ vehicleId: vehicle.id }); }} className="text-on-surface-variant hover:text-primary transition-colors">
                        <span className="material-symbols-outlined">visibility</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}
