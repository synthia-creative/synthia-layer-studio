(() => {
    'use strict';
    let database = null, revision = 0, saveSequence = 0, transitions = 0;
    const writes = new Set();
    J.studioRecoveryPending = true;
    J.openStudioRecovery = () => {
        if (database)
            return database;
        database = new Promise((resolve, reject) => {
            if (typeof indexedDB === 'undefined') {
                reject(new Error('IndexedDB unavailable'));
                return;
            }
            const req = indexedDB.open('synthia-layer-studio-recovery-v1', 1);
            req.onupgradeneeded = () => req.result.createObjectStore('projects');
            req.onsuccess = () => { const db = req.result; db.onversionchange = () => { db.close(); database = null; }; resolve(db); };
            req.onerror = () => { database = null; reject(req.error); };
            req.onblocked = () => { database = null; reject(new Error('Recovery database is blocked by another tab')); };
        });
        return database;
    };
    J.readStudioSnapshot = async () => {
        const db = await J.openStudioRecovery();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('projects', 'readonly');
            const req = tx.objectStore('projects').get('latest');
            // Wait for the transaction, so callers may safely navigate after reading.
            tx.oncomplete = () => resolve(req.result);
            tx.onabort = () => reject(tx.error);
            tx.onerror = () => reject(tx.error);
        });
    };
    // 開始済み取引は終端まで待つ。open待ちの古い要求はrevisionで無効化する。
    J.withStudioRecoveryWriteBarrier = async apply => {
        transitions++;
        revision++;
        try {
            if (writes.size) await Promise.all(writes);
            return await apply();
        } finally {
            if (--transitions === 0) J.scheduleStudioRecovery?.();
        }
    };
    function writeSnapshot(db, update) {
        const tx = db.transaction('projects', 'readwrite');
        let failure;
        const outcome = new Promise(resolve => {
            tx.oncomplete = () => resolve(failure ? {state: 'error', error: failure} : {state: 'complete'});
            tx.onabort = () => resolve({state: failure ? 'error' : 'aborted', error: failure || tx.error});
            // errorは取引の終端ではない。abort/completeまで障壁を保持する。
            tx.onerror = event => { failure = event.target?.error || tx.error || new Error('Snapshot write failed'); };
        });
        writes.add(outcome);
        void outcome.then(() => writes.delete(outcome));
        try {
            update(tx.objectStore('projects'));
        } catch (error) {
            failure = error;
            try { tx.abort(); } catch (abortError) { /* 既に終了している場合も終端イベントを待つ。 */ }
        }
        return outcome;
    }
    function outcomeError(result) {
        return new Error(result.state === 'aborted'
            ? J.layerText('取引を中止しました', 'Transaction aborted')
            : (result.error?.message || J.layerText('取引が失敗しました', 'Transaction failed')));
    }
    function reportRecoveryHold(version) {
        J.studioRecoveryStatus?.(version === 'conflict'
            ? J.layerText('別タブと保存競合・復元用保存を保留しています', 'Another tab saved · Recovery save on hold')
            : J.layerText('ローカル保存の完了まで復元用保存を保留しています', 'Recovery save on hold until local save completes'));
    }
    J.deleteStudioSnapshot = async ticket => {
        if (transitions || (ticket && !J.projectPersistence.isCurrent(ticket))) return false;
        const rev = ++revision;
        const db = await J.openStudioRecovery();
        return J.projectPersistence.withStorageLock(async () => {
            if (transitions || rev !== revision || (ticket && !J.projectPersistence.isCurrent(ticket))) return false;
            const version = J.projectPersistence.localVersion();
            if (version !== 'current') {
                reportRecoveryHold(version);
                return false;
            }
            const result = await writeSnapshot(db, store => store.delete('latest'));
            if (result.state !== 'complete') throw outcomeError(result);
            return !transitions && rev === revision && (!ticket || J.projectPersistence.isCurrent(ticket));
        });
    };
    J.saveStudioSnapshot = async (project = J.ui.project, ticket = J.projectPersistence.capture()) => {
        if (transitions || J.studioRecoveryPending || !J.studioOn(project, 'autosave')) return false;
        if (!ticket) {
            J.studioRecoveryStatus?.(J.layerText('自動保存を保留しています', 'Recovery save on hold'));
            return false;
        }
        if (ticket.project !== project || !J.projectPersistence.isCurrent(ticket)) return false;
        const rev = revision, sequence = ++saveSequence;
        const current = () => !transitions && rev === revision && sequence === saveSequence &&
            !J.studioRecoveryPending && J.projectPersistence.isCurrent(ticket) && J.studioOn(project, 'autosave');
        try {
            J.studioRecoveryStatus?.(J.layerText('自動保存中…', 'Saving recovery snapshot…'));
            const db = await J.openStudioRecovery();
            return await J.projectPersistence.withStorageLock(async () => {
                if (!current()) return false;
                const version = J.projectPersistence.localVersion();
                if (version !== 'current' || !J.projectPersistence.readyForRecovery(ticket)) {
                    reportRecoveryHold(version);
                    return false;
                }
                const snapshot = { schema: 1, time: Date.now(), project: structuredClone(project) };
                const result = await writeSnapshot(db, store => store.put(snapshot, 'latest'));
                if (!current()) return false;
                if (result.state !== 'complete') throw outcomeError(result);
                J.studioRecoveryStatus?.(J.layerText('保存済み ', 'Saved ') + new Date(snapshot.time).toLocaleTimeString());
                return true;
            });
        } catch (e) {
            if (current()) J.studioRecoveryStatus?.(J.layerText('自動保存に失敗: ', 'Autosave failed: ') + e.message);
            return false;
        }
    };
})();
