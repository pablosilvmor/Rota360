export type DocumentationState = 'valid' | 'expired' | 'pending';

export interface DocumentationStatusInfo {
  state: DocumentationState;
  yearLabel: string;
  message: string;
  shortLabel: 'VÁLIDA' | 'Vencido' | 'Pendente';
  updatedAtLabel?: string;
  updatedBy?: string;
  notes?: string;
}

export function getDocumentationStatusInfo(vehicle: any): DocumentationStatusInfo {
  const status = String(vehicle?.exerciceStatus || '').trim();
  const year = String(vehicle?.exerciceYear || '').trim();
  const updatedAtLabel = vehicle?.docUpdatedAt
    ? new Date(vehicle.docUpdatedAt).toLocaleDateString('pt-BR')
    : undefined;

  if (status === 'Vencido') {
    return {
      state: 'expired',
      yearLabel: year ? `Exercício ${year}` : 'Exercício Vencido',
      message: 'O licenciamento está atrasado.',
      shortLabel: 'Vencido',
      updatedAtLabel,
      updatedBy: vehicle?.docUpdatedBy,
      notes: vehicle?.docNotes,
    };
  }

  if (status === 'Pendente' || (!year && !status)) {
    return {
      state: 'pending',
      yearLabel: year ? `Exercício ${year}` : 'Exercício não informado',
      message: 'Documentação pendente de verificação.',
      shortLabel: 'Pendente',
      updatedAtLabel,
      updatedBy: vehicle?.docUpdatedBy,
      notes: vehicle?.docNotes,
    };
  }

  return {
    state: 'valid',
    yearLabel: `Exercício ${year || new Date().getFullYear()}`,
    message: 'Documentação em dia e verificada.',
    shortLabel: 'VÁLIDA',
    updatedAtLabel,
    updatedBy: vehicle?.docUpdatedBy,
    notes: vehicle?.docNotes,
  };
}
