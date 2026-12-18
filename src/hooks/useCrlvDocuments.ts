import { useState, useEffect, useCallback } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import {
  CrlvConfigDoc,
  DriveCrlvFile,
  analyzeDriveLink,
  matchVehicleToDriveFile,
} from '../lib/crlvUtils';

export function useCrlvDocuments() {
  const { user, userData } = useAuth();
  const [config, setConfig] = useState<CrlvConfigDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setConfig(null);
      setLoading(false);
      return;
    }

    const docRef = doc(db, 'config', 'crlv');
    const unsubscribe = onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as CrlvConfigDoc;
          setConfig({
            folderUrl: data.folderUrl || '',
            folderId: data.folderId || '',
            apiKey: data.apiKey || '',
            files: Array.isArray(data.files) ? data.files : [],
            lastSyncAt: data.lastSyncAt,
            lastSyncBy: data.lastSyncBy,
            source: data.source,
            manualOverrides: data.manualOverrides || {},
          });
        } else {
          setConfig(null);
        }
        setLoading(false);
      },
      (err) => {
        console.error('Erro ao carregar configuração CRLV:', err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user]);

  const syncFolder = useCallback(
    async (customUrl?: string) => {
      const targetUrl = (customUrl ?? config?.folderUrl ?? '').trim();

      const { folderId, error: linkError } = analyzeDriveLink(targetUrl);
      if (!folderId) {
        const msg = linkError || 'Link do Google Drive inválido.';
        setSyncError(msg);
        return { ok: false, filesCount: 0, error: msg };
      }

      setSyncing(true);
      setSyncError(null);

      try {
        const res = await fetch('/api/drive/folder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            folderUrl: targetUrl,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          const errMsg = data?.error || 'Não foi possível sincronizar a pasta do Google Drive.';
          setSyncError(errMsg);
          return { ok: false, filesCount: 0, error: errMsg };
        }

        const syncedFiles: DriveCrlvFile[] = Array.isArray(data.files) ? data.files : [];
        const updatedBy = userData?.name || user?.email || 'Sistema';

        const nextConfig: CrlvConfigDoc = {
          folderUrl: targetUrl,
          folderId: data.folderId || folderId,
          files: syncedFiles,
          lastSyncAt: Date.now(),
          lastSyncBy: updatedBy,
          source: data.source || 'public',
          manualOverrides: config?.manualOverrides || {},
        };

        await setDoc(doc(db, 'config', 'crlv'), nextConfig, { merge: true });
        return { ok: true, filesCount: syncedFiles.length };
      } catch (err: any) {
        const msg = 'Erro de conexão ao consultar a pasta do Google Drive.';
        setSyncError(msg);
        return { ok: false, filesCount: 0, error: msg };
      } finally {
        setSyncing(false);
      }
    },
    [config?.folderUrl, config?.manualOverrides, userData?.name, user?.email]
  );

  const setManualOverride = useCallback(
    async (vehicleId: string, fileId: string | null) => {
      const nextOverrides = { ...(config?.manualOverrides || {}) };
      if (fileId) nextOverrides[vehicleId] = fileId;
      else delete nextOverrides[vehicleId];

      await setDoc(
        doc(db, 'config', 'crlv'),
        { manualOverrides: nextOverrides },
        { merge: true }
      );
    },
    [config?.manualOverrides]
  );

  const matchVehicle = useCallback(
    (vehicle: any): DriveCrlvFile | null => {
      return matchVehicleToDriveFile(
        vehicle,
        config?.files || [],
        config?.manualOverrides
      );
    },
    [config?.files, config?.manualOverrides]
  );

  return {
    config,
    files: config?.files || [],
    loading,
    syncing,
    syncError,
    setSyncError,
    syncFolder,
    setManualOverride,
    matchVehicle,
  };
}
