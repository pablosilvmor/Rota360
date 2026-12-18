export interface DriveCrlvFile {
  id: string;
  name: string;
  mimeType: string;
  size?: number;
  modifiedTime?: string;
}

export interface CrlvConfigDoc {
  folderUrl: string;
  folderId: string;
  apiKey?: string;
  files: DriveCrlvFile[];
  lastSyncAt?: number;
  lastSyncBy?: string;
  source?: string;
  manualOverrides?: Record<string, string>; // vehicleId -> fileId
}

export function normalizePlate(val: unknown): string {
  return String(val || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function extractDriveFolderId(input: string): string | null {
  const trimmed = String(input || '').trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{15,120}$/.test(trimmed)) return trimmed;

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    // keep original
  }

  for (const candidate of [trimmed, decoded]) {
    const folderMatch = candidate.match(/\/folders\/([a-zA-Z0-9_-]{8,120})/);
    if (folderMatch?.[1]) return folderMatch[1];

    // Match ?id=... or &id=... only when URL is NOT a /file/d/ link
    if (!candidate.includes('/file/d/')) {
      const idMatch = candidate.match(/[?&#]id=([a-zA-Z0-9_-]{8,120})/);
      if (idMatch?.[1]) return idMatch[1];
    }
  }

  return null;
}

export function analyzeDriveLink(input: string): {
  folderId: string | null;
  error?: string;
} {
  const trimmed = String(input || '').trim();
  if (!trimmed) {
    return { folderId: null, error: 'Informe o link da pasta compartilhada do Google Drive.' };
  }

  const folderId = extractDriveFolderId(trimmed);
  if (folderId) {
    return { folderId };
  }

  if (/\/file\/d\/[a-zA-Z0-9_-]+/i.test(trimmed)) {
    return {
      folderId: null,
      error:
        'Este link aponta para um arquivo PDF individual (/file/d/...). No Google Drive, abra a PASTA onde os CRLVs estão salvos, clique em Compartilhar > Copiar link da pasta (/drive/folders/...).',
    };
  }

  if (/drive\.google\.com\/drive\/(u\/\d+\/)?(my-drive|shared-with-me|recent|starred|trash)/i.test(trimmed)) {
    return {
      folderId: null,
      error:
        'Este link aponta para uma tela geral do Google Drive e não para uma pasta específica. Entre na pasta dos CRLVs e copie o link dela (/drive/folders/...).',
    };
  }

  return {
    folderId: null,
    error:
      'Link do Google Drive inválido. Copie o link de uma pasta compartilhada (ex: https://drive.google.com/drive/folders/...).',
  };
}

export function extractPlateCandidate(filename: string): string | null {
  const upper = String(filename || '').toUpperCase();
  // Match standard Mercosul (AAA1A23) or old format (AAA1234), with optional hyphen/space
  const match = upper.match(/[A-Z]{3}[-\s]?[0-9][A-Z0-9][0-9]{2}/);
  if (!match) return null;
  return normalizePlate(match[0]);
}

export function matchVehicleToDriveFile(
  vehicle: any,
  files: DriveCrlvFile[],
  manualOverrides?: Record<string, string>
): DriveCrlvFile | null {
  if (!vehicle || !Array.isArray(files) || files.length === 0) return null;

  // 1. Check explicit manual override if present
  const overrideFileId = manualOverrides?.[vehicle.id];
  if (overrideFileId) {
    const manualMatch = files.find((f) => f.id === overrideFileId);
    if (manualMatch) return manualMatch;
  }

  // 2. Automatic matching by normalized plate
  const plateNorm = normalizePlate(vehicle.plate);
  if (!plateNorm || plateNorm.length < 5) return null;

  const candidates = files.filter((file) => {
    const baseName = file.name.replace(/\.[^.]+$/, '');
    const baseNorm = normalizePlate(baseName);
    if (baseNorm === plateNorm) return true;

    const extracted = extractPlateCandidate(file.name);
    if (extracted && extracted === plateNorm) return true;

    return plateNorm.length >= 7 && baseNorm.includes(plateNorm);
  });

  if (candidates.length === 0) return null;

  // Prefer exact filename match and PDF files
  candidates.sort((a, b) => {
    const aBase = normalizePlate(a.name.replace(/\.[^.]+$/, ''));
    const bBase = normalizePlate(b.name.replace(/\.[^.]+$/, ''));
    const aExact = aBase === plateNorm ? 1 : 0;
    const bExact = bBase === plateNorm ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;

    const aPdf = a.name.toLowerCase().endsWith('.pdf') ? 1 : 0;
    const bPdf = b.name.toLowerCase().endsWith('.pdf') ? 1 : 0;
    return bPdf - aPdf;
  });

  return candidates[0];
}

export function getDrivePreviewUrl(fileId: string): string {
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
}

export function getDriveViewUrl(fileId: string): string {
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;
}

export function getDriveProxyFileUrl(
  fileId: string,
  options?: { download?: boolean; filename?: string }
): string {
  const params = new URLSearchParams();
  if (options?.download) params.set('download', '1');
  if (options?.filename) params.set('filename', options.filename);
  const qs = params.toString();
  return `/api/drive/file/${encodeURIComponent(fileId)}${qs ? `?${qs}` : ''}`;
}
