'use client';

import { RotateCcw, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { PERSONAS, BUSINESS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Page, PageHeader, Panel } from '../ui/Layout';
import { useToast } from '../ui/Toast';
import { useRole } from '../shell/RoleContext';

function Toggle({ label, detail, checked, onChange }: { label: string; detail: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle-row">
      <span><b>{label}</b><small>{detail}</small></span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden className="switch" />
    </label>
  );
}

export function SettingsPage() {
  const role = useRole();
  const persona = PERSONAS[role];
  const { prefs, setPrefs, reset } = useDemo();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  return (
    <Page>
      <PageHeader eyebrow="PREFERENCES" title="Settings" detail="Your profile and how Sutr looks, sounds and behaves on this device." />
      <div className="grid-2">
        <Panel eyebrow="Profile" title={persona.name}>
          <dl className="facts stacked">
            <div><dt>Role</dt><dd>{persona.title}</dd></div>
            <div><dt>Business</dt><dd>{BUSINESS.legalName}</dd></div>
            <div><dt>Location</dt><dd>{BUSINESS.location}</dd></div>
            <div><dt>Account type</dt><dd>Fictional demo account</dd></div>
          </dl>
          <p className="muted"><ShieldCheck size={14} aria-hidden style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />Switching roles in the top bar only changes fictional demo data. Sign-in and local business access are separate from this demo session.</p>
        </Panel>
        <Panel eyebrow="Voice" title="Speech & language">
          <div className="field">
            <label htmlFor="speak">Spoken replies</label>
            <select id="speak" value={prefs.speakMode} onChange={(e) => setPrefs({ speakMode: e.target.value as 'off' | 'voice-only' | 'always' })}>
              <option value="voice-only">Only when I spoke the request</option>
              <option value="always">Always, even for typed requests</option>
              <option value="off">Never — text only</option>
            </select>
          </div>
          <Toggle label="Allow spoken “yes” to confirm" detail="Off (safer): you tap Confirm. On: saying haan / yes / confirm confirms a change hands-free. Speech recognition can mishear, so keep this off unless you need it." checked={prefs.voiceConfirm} onChange={(v) => setPrefs({ voiceConfirm: v })} />
          <Toggle label="Mute voice" detail="Silences spoken replies without changing the setting above." checked={prefs.muted} onChange={(v) => setPrefs({ muted: v })} />
          <div className="field">
            <label htmlFor="lang">Listening language</label>
            <select id="lang" value={prefs.language} onChange={(e) => setPrefs({ language: e.target.value as 'auto' | 'hi-IN' | 'en-IN' })}>
              <option value="auto">Auto-detect (Hindi · Hinglish · English)</option>
              <option value="hi-IN">Hindi · Hinglish</option>
              <option value="en-IN">English (India)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="stt">Speech recognition engine</label>
            <select id="stt" value={prefs.sttEngine} onChange={(e) => setPrefs({ sttEngine: e.target.value as 'auto' | 'local' | 'whisper' | 'browser' })}>
              <option value="auto">Automatic (local Shruti)</option>
              <option value="local">Local — Shruti (fast, tiny, Hinglish-trained)</option>
              <option value="whisper">Local — Whisper large-v3-turbo (slower, more accurate)</option>
              <option value="browser">Browser service (may upload audio)</option>
            </select>
            <p className="field-hint">Local keeps audio on this Mac. The browser engine uses Chrome’s or Safari’s own service, which may send audio to Google or Apple.</p>
          </div>
          <div className="field">
            <label htmlFor="tts">Voice engine</label>
            <select id="tts" value={prefs.ttsEngine} onChange={(e) => setPrefs({ ttsEngine: e.target.value as 'auto' | 'piper' | 'browser' })}>
              <option value="auto">Automatic (Piper first)</option>
              <option value="piper">Piper — local</option>
              <option value="browser">System voice</option>
            </select>
          </div>
        </Panel>
        <Panel eyebrow="Interface" title="Motion & cursor">
          <Toggle label="Cursor halo" detail="A soft ring follows your mouse on desktop. Off automatically on touch screens." checked={prefs.cursorHalo} onChange={(v) => setPrefs({ cursorHalo: v })} />
          <p className="muted">Sutr also follows your device’s “reduce motion” setting: animations become simple fades and 3D visuals are replaced by still artwork.</p>
        </Panel>
        <Panel eyebrow="Demo data" title="Reset this session">
          <p className="muted">Orders, payments, stock changes, offers and voice history live only in this browser tab. Reset returns every record to the original fictional data.</p>
          <Button variant="danger" icon={<RotateCcw size={15} />} onClick={() => setConfirm(true)}>Reset demo data</Button>
        </Panel>
      </div>
      <Dialog open={confirm} onClose={() => setConfirm(false)} size="sm" title="Reset demo data?" eyebrow="RESET" footer={<><Button variant="ghost" onClick={() => setConfirm(false)}>Keep my changes</Button><Button variant="danger" onClick={() => { reset(); setConfirm(false); toast.success('Demo data reset', 'All records are back to the original sample.'); }}>Reset everything</Button></>}>
        <p>Every order, payment, stock adjustment and offer you created in this session will be removed. This cannot be undone.</p>
      </Dialog>
    </Page>
  );
}
