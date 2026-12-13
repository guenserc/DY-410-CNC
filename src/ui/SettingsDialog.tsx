/**
 * Réglages de la machine simulée. Tout ce qui est encore inconnu sur le vrai tour
 * se règle ici et reste enregistré dans le navigateur (localStorage).
 */
import { useState } from 'react';
import { CycleParams, DEFAULT_SETTINGS, Range, Settings } from '../machine/settings';

interface Props {
  value: Settings;
  onSave: (s: Settings) => void;
  onClose: () => void;
  /** Remet la table d'outils pré-réglée ou vierge (pour s'entraîner aux mesures). */
  onToolTable: (kind: 'preset' | 'blank') => void;
}

export function SettingsDialog({ value, onSave, onClose, onToolTable }: Props) {
  const [s, setS] = useState<Settings>(structuredClone(value));
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const num = (k: keyof Settings) => (
    <input
      type="number"
      inputMode="decimal"
      value={s[k] as number}
      onChange={(e) => set(k, Number(e.target.value) as never)}
    />
  );
  /** Champ numérique d'un paramètre de cycle (manuel chap. 14). */
  const cyc = (k: keyof CycleParams) => (
    <input
      type="number"
      inputMode="decimal"
      step="any"
      value={s.cycles[k] as number}
      onChange={(e) => setS({ ...s, cycles: { ...s.cycles, [k]: Number(e.target.value) } })}
    />
  );
  const setRange = (r: Range, field: 'min' | 'max', v: number) =>
    setS({ ...s, spindleRanges: { ...s.spindleRanges, [r]: { ...s.spindleRanges[r], [field]: v } } });

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Réglages">
        <h2>Réglages de la machine simulée</h2>
        <p className="dim">
          Valeurs de départ = hypothèses du plan, à corriger quand on connaîtra la vraie machine.
        </p>
        <div className="form">
          <label>Unités
            <select value={s.units} onChange={(e) => set('units', e.target.value as Settings['units'])}>
              <option value="mm">Millimètres (G21)</option>
              <option value="in">Pouces (G20)</option>
            </select>
          </label>
          <label>Tourelle
            <select
              value={s.turret}
              onChange={(e) => {
                const turret = e.target.value as Settings['turret'];
                // Tourelle devant = X+ vers l'opérateur (bas de la vue), manuel p. 1-3.
                setS({ ...s, turret, xPlusDown: turret === 'front' });
              }}
            >
              <option value="front">Devant (entre broche et opérateur)</option>
              <option value="rear">Derrière</option>
            </select>
          </label>
          <label>Sens de X+ dans la vue
            <select value={s.xPlusDown ? 'down' : 'up'} onChange={(e) => set('xPlusDown', e.target.value === 'down')}>
              <option value="down">Vers le bas (vers l'opérateur)</option>
              <option value="up">Vers le haut</option>
            </select>
          </label>
          <label>Postes de tourelle {num('toolStations')}</label>
          <label>Version du logiciel
            <input value={s.softwareVersion} onChange={(e) => set('softwareVersion', e.target.value)} />
          </label>
          <label className="check">
            <input type="checkbox" checked={s.doorInterlock} onChange={(e) => set('doorInterlock', e.target.checked)} />
            Porte ouverte = broche et cycle bloqués
          </label>
          <label>Choix de la gamme de broche
            <select value={s.rangeSelect} onChange={(e) => set('rangeSelect', e.target.value as Settings['rangeSelect'])}>
              <option value="lever">Levier sur la machine (sélecteur L/M/H)</option>
              <option value="mcode">Par le programme : M41 = L, M42 = M, M43 = H (manuel p. 12-5)</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={s.stopOnToolChange} onChange={(e) => set('stopOnToolChange', e.target.checked)} />
            Arrêt à chaque changement d'outil dans un programme (tourelle manuelle, manuel p. 2-2)
          </label>
          <fieldset>
            <legend>Gammes de broche (tr/min)</legend>
            {(['L', 'M', 'H'] as Range[]).map((r) => (
              <div key={r} className="row">
                <b>{r}</b>
                <input type="number" value={s.spindleRanges[r].min} onChange={(e) => setRange(r, 'min', Number(e.target.value))} />
                <span>à</span>
                <input type="number" value={s.spindleRanges[r].max} onChange={(e) => setRange(r, 'max', Number(e.target.value))} />
              </div>
            ))}
          </fieldset>
          <fieldset>
            <legend>Vitesses (mm/min)</legend>
            <label>Jog lent {num('jogSlow')}</label>
            <label>Jog rapide {num('jogFast')}</label>
            <label>Prise d'origine {num('homingRate')}</label>
            <label>Rapide (G0, TOOL CHECK) {num('rapidRate')}</label>
          </fieldset>
          <fieldset>
            <legend>Courses (pointe d'outil, mm)</legend>
            <label>X maxi (diamètre, origine machine) {num('xMaxDia')}</label>
            <label>X mini (diamètre) {num('xMinDia')}</label>
            <label>Z maxi (depuis le mandrin, origine machine) {num('zMax')}</label>
            <label>Z mini {num('zMin')}</label>
          </fieldset>
          <fieldset>
            <legend>Mandrin et brut (mm)</legend>
            <label>Diamètre du mandrin {num('chuckDia')}</label>
            <label>Épaisseur du mandrin {num('chuckLength')}</label>
            <label>Diamètre du brut {num('stockDia')}</label>
            <label>Longueur sortie du brut {num('stockStickout')}</label>
          </fieldset>
          <fieldset>
            <legend>Paramètres des cycles (manuel chap. 14, en mm)</legend>
            <p className="dim">Valeurs par défaut du manuel, converties des pouces. À recopier depuis la machine : F1 Setup ► F3 Config ► F3 Parms (manuel p. 14-9).</p>
            <label>P43 Profondeur de passe G71/G72 (rayon) {cyc('depth')}</label>
            <label>P44 Dégagement G71/G72 {cyc('escape')}</label>
            <label>P58 Angle de dégagement G71/G72 (°) {cyc('escapeAngle')}</label>
            <label>P73 Retrait de débourrage G74/G75 {cyc('peckRetract')}</label>
            <label>P83 Garde au fond de trou G83 {cyc('drillClearance')}</label>
            <label className="check">
              <input type="checkbox" checked={s.cycles.g70SinglePass} onChange={(e) => setS({ ...s, cycles: { ...s.cycles, g70SinglePass: e.target.checked } })} />
              P247 G70 en une seule passe
            </label>
          </fieldset>
          <fieldset>
            <legend>Paramètres de filetage (manuel chap. 14, en mm)</legend>
            <label>P49 Chanfrein de sortie (× pas) {cyc('threadChamfer')}</label>
            <label>P50 Passes de finition G76 {cyc('threadFinishCount')}</label>
            <label>P51 Angle de pénétration G76 (°) {cyc('threadAngle')}</label>
            <label>P52 Passe mini G76 (rayon) {cyc('threadMinDepth')}</label>
            <label>P53 Surépaisseur de finition G76 (rayon) {cyc('threadAllowance')}</label>
            <label>P246 Seuil « virgule implicite » D/P/Q en mm {cyc('impliedThresholdMm')}</label>
            <label>P245 Seuil « virgule implicite » D/P/Q en pouces {cyc('impliedThresholdIn')}</label>
          </fieldset>
          <fieldset>
            <legend>Table d'outils et origine pièce (exercices)</legend>
            <p className="dim">
              « Pré-réglée » : correcteurs justes, comme si un collègue avait déjà tout mesuré. « Vierge » : correcteurs à zéro
              et origine pièce par défaut, pour s'entraîner aux mesures par affleurement (manuel chap. 4 et 5).
            </p>
            <div className="row">
              <button type="button" onClick={() => onToolTable('preset')}>Table pré-réglée</button>
              <button type="button" onClick={() => onToolTable('blank')}>Table vierge</button>
            </div>
          </fieldset>
        </div>
        <div className="dialog-actions">
          <button type="button" onClick={() => setS(structuredClone(DEFAULT_SETTINGS))}>Valeurs par défaut</button>
          <span className="spacer" />
          <button type="button" onClick={onClose}>Annuler</button>
          <button type="button" className="primary" onClick={() => onSave(s)}>Enregistrer</button>
        </div>
      </div>
    </div>
  );
}
