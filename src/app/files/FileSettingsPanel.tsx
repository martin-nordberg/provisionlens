import { useEffect, useState } from 'react'
import { Field, SelectField, SwitchField } from '@/app/components/fields.tsx'
import { TIPS } from '@/app/tips.ts'
import { Button } from '@/components/ui/button'
import { useSettings } from '@/state/settingsStore.ts'
import { getStoreClient } from '@/state/storeClient.ts'
import type { EncryptionInfo } from '@/worker/storeProtocol.ts'
import { backupFolderName, chooseBackupFolder, stopBackupFolder } from './backupFolder.ts'
import {
  refreshPlanHistory,
  refreshRollingBackups,
  replacePlensRecoveryKey,
  restorePlanVersion,
  saveRollingBackupAs,
  setPlensEncryption,
  usePlanHistory,
  useRollingBackups,
} from './fileSettings.ts'
import { allowShareFolder, changePlensPassword, shareFolderAllowed, usePlensFile } from './plensFile.ts'

// File settings for the open .plens file: encryption, password, recovery key [FR-STO-5], backups [FR-STO-6] and
// sharing it with another computer [FR-STO-16]. Shown on Setup › File settings.

const IDLE_OPTIONS = [
  { value: '5', label: '5 minutes' },
  { value: '10', label: '10 minutes' },
  { value: '15', label: '15 minutes' },
  { value: '30', label: '30 minutes' },
  { value: '60', label: '1 hour' },
  { value: '120', label: '2 hours' },
  { value: 'never', label: 'Never' },
] as const

/** This computer's sharing settings [FR-STO-16]: kept in this browser, not in the file. */
function SharingSettings() {
  const deviceName = useSettings((s) => s.deviceName)
  const idle = useSettings((s) => s.shareIdleMinutes)
  const auto = useSettings((s) => s.autoTakeover)
  const set = useSettings((s) => s.set)
  const file = usePlensFile((s) => s.file)
  const [allowed, setAllowed] = useState<boolean | null>(null)
  useEffect(() => {
    if (file?.handle) void shareFolderAllowed().then(setAllowed)
  }, [file])
  return (
    <section className="grid gap-2" aria-labelledby="plens-settings-sharing">
      <h3 id="plens-settings-sharing" className="font-medium">
        Sharing with another computer
      </h3>
      <p className="text-muted-foreground text-sm">
        For a file in a synced folder, such as OneDrive, used from two computers: one edits at a time, and the other
        follows it read-only. These settings are this computer’s.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Field
          label="This computer’s name"
          tip={TIPS['share.deviceName']}
          type="text"
          value={deviceName}
          onCommit={(v) => set({ deviceName: String(v ?? '').trim() || 'This device' })}
        />
        <SelectField
          label="Hand the file over after"
          tip={TIPS['share.idle']}
          value={idle === null ? 'never' : String(idle)}
          options={[...IDLE_OPTIONS]}
          onChange={(v) => set({ shareIdleMinutes: v === 'never' ? null : Number(v) })}
        />
        <SwitchField
          label="Take the file when it’s free"
          tip={TIPS['share.autoTakeover']}
          checked={auto}
          onChange={(v) => set({ autoTakeover: v })}
        />
      </div>
      {file?.handle && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span data-testid="settings-share-folder" className="text-muted-foreground">
            {allowed
              ? 'The file’s folder is allowed: either computer can ask the other to hand the file over.'
              : 'Allow the folder the file is in, on both computers, so either can ask the other to hand the file over.'}
          </span>
          {!allowed && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void allowShareFolder().then((ok) => ok && setAllowed(true))}
            >
              Allow the folder…
            </Button>
          )}
        </div>
      )}
    </section>
  )
}

export function FileSettingsPanel() {
  const file = usePlensFile((s) => s.file)
  const busy = usePlensFile((s) => s.prompt !== null)
  const [info, setInfo] = useState<EncryptionInfo | null>(null)
  const [folder, setFolder] = useState<string | null>(null)
  const backups = useRollingBackups((s) => s.list)
  const versions = usePlanHistory((s) => s.list)

  useEffect(() => {
    if (!file || busy) return
    void getStoreClient().request('encryptionInfo', {}).then(setInfo)
    void backupFolderName().then(setFolder)
    void refreshRollingBackups(file.fileId)
    void refreshPlanHistory()
  }, [file, busy])

  if (!file) return null
  const editable = !file.readOnly
  return (
    <div className="flex max-w-xl flex-col gap-5">
      <section className="grid gap-2" aria-labelledby="plens-settings-encryption">
        <h3 id="plens-settings-encryption" className="font-medium">
          Encryption
        </h3>
        <p data-testid="settings-encryption" className="text-muted-foreground text-sm">
          {info === null
            ? '…'
            : info.encrypted
              ? `Encrypted with a password${info.hasRecoveryKey ? ', with a recovery key.' : '. No recovery key yet.'}`
              : 'Not encrypted: anyone with the file can read it.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {info?.encrypted ? (
            <>
              <Button size="sm" variant="outline" disabled={!editable} onClick={() => void changePlensPassword()}>
                Change password…
              </Button>
              <Button size="sm" variant="outline" disabled={!editable} onClick={() => void replacePlensRecoveryKey()}>
                {info.hasRecoveryKey ? 'New recovery key…' : 'Create recovery key…'}
              </Button>
              <Button size="sm" variant="outline" disabled={!editable} onClick={() => void setPlensEncryption(false)}>
                Turn off encryption…
              </Button>
            </>
          ) : (
            <Button size="sm" variant="outline" disabled={!editable} onClick={() => void setPlensEncryption(true)}>
              Turn on encryption…
            </Button>
          )}
        </div>
      </section>

      <section className="grid gap-2" aria-labelledby="plens-settings-folder">
        <h3 id="plens-settings-folder" className="font-medium">
          Backup folder
        </h3>
        <p data-testid="settings-backup-folder" className="text-muted-foreground text-sm">
          {folder
            ? `A dated copy goes to “${folder}” when you close a file, once a day (30 days kept, then one a month).`
            : 'No backup folder. Choose one (for example on a USB drive or a synced folder) for daily copies.'}
        </p>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => void chooseBackupFolder().then((n) => n && setFolder(n))}>
            {folder ? 'Change folder…' : 'Choose backup folder…'}
          </Button>
          {folder && (
            <Button size="sm" variant="ghost" onClick={() => void stopBackupFolder().then(() => setFolder(null))}>
              Stop using it
            </Button>
          )}
        </div>
      </section>

      <SharingSettings />

      <section className="grid gap-2" aria-labelledby="plens-settings-backups">
        <h3 id="plens-settings-backups" className="font-medium">
          Backups in this browser
        </h3>
        <p className="text-muted-foreground text-sm">
          A copy is kept each time you close the file: the newest 5, and the last of each of the past 14 days.
        </p>
        <ul data-testid="settings-backups" className="grid max-h-40 gap-1 overflow-auto text-sm">
          {backups.length === 0 && <li className="text-muted-foreground">None yet.</li>}
          {backups.map((b) => (
            <li key={b.name} className="flex items-center justify-between gap-2">
              <span>
                {b.at.toLocaleString()} · {Math.round(b.size / 1024)} KB
              </span>
              <Button size="sm" variant="ghost" onClick={() => void saveRollingBackupAs(b.name)}>
                Save a copy…
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <section className="grid gap-2" aria-labelledby="plens-settings-plan-history">
        <h3 id="plens-settings-plan-history" className="font-medium">
          Plan history
        </h3>
        <p className="text-muted-foreground text-sm">
          Earlier versions of the plan, kept in the file: about one for each 15 minutes of editing, the last 30.
          Restoring one changes only the plan, not the ledger.
        </p>
        <ul data-testid="settings-plan-history" className="grid max-h-40 gap-1 overflow-auto text-sm">
          {versions.length === 0 && <li className="text-muted-foreground">None yet.</li>}
          {versions.map((v) => (
            <li key={v.id} className="flex items-center justify-between gap-2">
              <span>{new Date(v.savedAt).toLocaleString()}</span>
              {editable && (
                <Button size="sm" variant="ghost" onClick={() => void restorePlanVersion(v.id, v.savedAt)}>
                  Restore…
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
