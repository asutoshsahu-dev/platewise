import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  PackagePlus,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
} from 'lucide-react';
import { api, isAbortError } from '../api';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassSegmented,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from '../components/GlassControls';
import { ListCardsSkeleton } from '../components/Skeletons';
import { useToast } from '../context/ToastContext';
import { formatRupeesFromPaise, formatTimestamp, getIstDateStr } from '../format';

const SUBTABS = [
  { value: 'stock', label: 'Stock & Ledger', mobileLabel: 'Stock' },
  { value: 'procurement', label: 'Smart Procurement', mobileLabel: 'Procure' },
  { value: 'hygiene', label: 'Food Safety & Allergens', mobileLabel: 'Safety' },
];

const HYGIENE_CHECKS = [
  { key: 'kitchen_clean', label: 'Cooking surfaces & floors sanitized' },
  { key: 'water_tested', label: 'Drinking water filter / cooler verified' },
  { key: 'utensils_sanitized', label: 'Utensils washed & stored dry' },
  { key: 'staff_gloves_caps', label: 'Staff wearing hair caps & clean gloves' },
  { key: 'storage_temp_ok', label: 'Fridge / cold storage temperature safe' },
  { key: 'pest_control_ok', label: 'Zero pest signs in store room' },
  { key: 'waste_segregated', label: 'Wet & dry waste segregated properly' },
  { key: 'allergen_checked', label: 'Veg / Non-Veg / Allergen separation checked' },
];

export function InventoryPage({ token, user }) {
  const { showToast } = useToast();
  const [tab, setTab] = useState('stock');
  const [ingredients, setIngredients] = useState([]);
  const [txs, setTxs] = useState([]);
  const [proc, setProc] = useState(null);
  const [procDays, setProcDays] = useState('3');
  const [hygieneLogs, setHygieneLogs] = useState([]);
  const [allergens, setAllergens] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const [newIng, setNewIng] = useState({
    name: '',
    category: 'grain',
    unit: 'kg',
    current_stock: '0',
    reorder_level: '10',
    per_plate_qty: '',
    supplier_name: '',
    expiry_date: '',
  });
  const [txDraft, setTxDraft] = useState({ ingredientId: '', tx_type: 'purchase', qty: '', note: '' });
  const [hygieneForm, setHygieneForm] = useState({
    shift: 'morning',
    inspector_name: user?.name || '',
    storage_temp_c: '4.0',
    prep_completed_at: '',
    notes: '',
    checks: Object.fromEntries(HYGIENE_CHECKS.map((c) => [c.key, true])),
  });

  const loadAll = useCallback(
    async (signal) => {
      try {
        const [ingList, txList, procData, hygList, algData] = await Promise.all([
          api.getInventory(token, { signal }),
          api.getInventoryTransactions(token, 25, { signal }),
          api.getProcurementSuggestions(token, Number(procDays), { signal }),
          api.getHygieneLogs(token, { signal }),
          api.getAllergenMatrix(token, { signal }),
        ]);
        if (signal?.aborted) return;
        setIngredients(ingList);
        setTxs(txList);
        setProc(procData);
        setHygieneLogs(hygList);
        setAllergens(algData);
        setTxDraft((prev) => ({
          ...prev,
          ingredientId: prev.ingredientId || String(ingList[0]?.id || ''),
        }));
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) return;
        showToast({ tone: 'rose', text: err.message || 'Could not load kitchen inventory.' });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [token, procDays, showToast],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  const handleSeedStarter = async () => {
    setBusy('seed');
    try {
      const res = await api.seedStarterInventory(token);
      showToast({
        tone: 'emerald',
        text: res.added > 0 ? `Loaded ${res.added} Odisha starter ingredients (stock 0 — enter actuals).` : 'Starter catalog already loaded.',
      });
      await loadAll();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Failed to load starter pantry.' });
    } finally {
      setBusy('');
    }
  };

  const handleAddIngredient = async (e) => {
    e.preventDefault();
    setBusy('add');
    try {
      await api.createIngredient(token, {
        name: newIng.name.trim(),
        category: newIng.category,
        unit: newIng.unit,
        current_stock: Number(newIng.current_stock || 0),
        reorder_level: Number(newIng.reorder_level || 0),
        per_plate_qty: newIng.per_plate_qty ? Number(newIng.per_plate_qty) : null,
        supplier_name: newIng.supplier_name.trim() || null,
        expiry_date: newIng.expiry_date || null,
      });
      showToast({ tone: 'emerald', text: `Added ${newIng.name.trim()}.` });
      setNewIng({ name: '', category: 'grain', unit: 'kg', current_stock: '0', reorder_level: '10', per_plate_qty: '', supplier_name: '', expiry_date: '' });
      await loadAll();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not add ingredient.' });
    } finally {
      setBusy('');
    }
  };

  const handleRecordTx = async (e) => {
    e.preventDefault();
    if (!txDraft.ingredientId || !txDraft.qty || Number(txDraft.qty) === 0) return;
    setBusy('tx');
    try {
      await api.recordInventoryTx(token, Number(txDraft.ingredientId), {
        tx_type: txDraft.tx_type,
        qty: Number(txDraft.qty),
        note: txDraft.note.trim() || null,
      });
      showToast({ tone: 'emerald', text: 'Stock movement recorded.' });
      setTxDraft((prev) => ({ ...prev, qty: '', note: '' }));
      await loadAll();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not record stock movement.' });
    } finally {
      setBusy('');
    }
  };

  const handleSaveHygiene = async (e) => {
    e.preventDefault();
    setBusy('hygiene');
    try {
      await api.createHygieneLog(token, {
        log_date: getIstDateStr(0),
        shift: hygieneForm.shift,
        inspector_name: hygieneForm.inspector_name.trim(),
        storage_temp_c: hygieneForm.storage_temp_c !== '' ? Number(hygieneForm.storage_temp_c) : null,
        prep_completed_at: hygieneForm.prep_completed_at.trim() || null,
        notes: hygieneForm.notes.trim() || null,
        ...hygieneForm.checks,
      });
      showToast({ tone: 'emerald', text: 'Hygiene inspection logged.' });
      setHygieneForm((prev) => ({ ...prev, notes: '' }));
      await loadAll();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not save hygiene log.' });
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Inventory &amp; Food Safety
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Track pantry stock, demand-driven procurement estimates, hygiene logs, and allergens.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ingredients.length === 0 && (
            <button
              type="button"
              disabled={busy === 'seed'}
              onClick={handleSeedStarter}
              className={`inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
            >
              <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              {busy === 'seed' ? 'Loading...' : 'Load Odisha Starter Pantry'}
            </button>
          )}
          <button
            type="button"
            onClick={() => loadAll()}
            aria-label="Refresh inventory"
            className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <GlassSegmented
          ariaLabel="Inventory sections"
          size="sm"
          nowrap
          value={tab}
          onChange={setTab}
          options={SUBTABS}
        />
      </div>

      <div key={tab} className="animate-fade-in-up mt-6">
        {loading ? (
          <ListCardsSkeleton count={3} />
        ) : tab === 'stock' ? (
          <div className="space-y-6">
            {/* Ingredient Stock Table */}
            <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 px-5 py-3.5">
                <h2 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                  <Boxes className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  Current Stock ({ingredients.length})
                </h2>
                <button
                  type="button"
                  disabled={busy === 'seed'}
                  onClick={handleSeedStarter}
                  className="inline-flex min-h-[36px] items-center rounded-full px-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 hover:underline"
                >
                  + Add missing starter items
                </button>
              </div>
              {ingredients.length === 0 ? (
                <p className="p-8 text-center text-sm text-stone-500">
                  No ingredients tracked yet. Click &ldquo;Load Odisha Starter Pantry&rdquo; or add an item below.
                </p>
              ) : (
                <>
                  {/* Mobile Stock Cards (all fields visible without horizontal scrolling) */}
                  <ul className="divide-y divide-stone-100 md:hidden">
                    {ingredients.map((ing) => (
                      <li key={ing.id} className="space-y-1.5 px-4 py-3 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <p className="min-w-0 font-semibold text-stone-900">{ing.name}</p>
                          {ing.is_expired ? (
                            <span className="shrink-0 whitespace-nowrap rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                              Expired
                            </span>
                          ) : ing.is_expiring_soon ? (
                            <span className="shrink-0 whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              Expiring Soon
                            </span>
                          ) : ing.is_low_stock ? (
                            <span className="shrink-0 whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              Low Stock
                            </span>
                          ) : (
                            <span className="shrink-0 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              OK
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] tabular-nums text-stone-600">
                          <span>
                            Stock: <strong className="text-stone-900">{ing.current_stock} {ing.unit}</strong>
                          </span>
                          <span>Reorder: {ing.reorder_level} {ing.unit}</span>
                          {ing.expiry_date && <span>Exp: {ing.expiry_date}</span>}
                        </div>
                        {ing.supplier_name && (
                          <p className="truncate text-[11px] text-stone-500">{ing.supplier_name}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-stone-100 text-[10px] uppercase tracking-wider text-stone-500">
                        <tr>
                          <th className="px-4 py-2.5">Ingredient</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Stock</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Reorder</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Expiry</th>
                          <th className="px-4 py-2.5">Supplier</th>
                          <th className="whitespace-nowrap px-4 py-2.5 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 text-stone-700">
                        {ingredients.map((ing) => (
                          <tr key={ing.id}>
                            <td className="px-4 py-2.5 font-semibold text-stone-900">{ing.name}</td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-bold tabular-nums">
                              {ing.current_stock} {ing.unit}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-stone-500">
                              {ing.reorder_level} {ing.unit}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{ing.expiry_date || '—'}</td>
                            <td className="px-4 py-2.5">{ing.supplier_name || '—'}</td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right">
                              {ing.is_expired ? (
                                <span className="whitespace-nowrap rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                  Expired
                                </span>
                              ) : ing.is_expiring_soon ? (
                                <span className="whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                  Expiring Soon
                                </span>
                              ) : ing.is_low_stock ? (
                                <span className="whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                  Low Stock
                                </span>
                              ) : (
                                <span className="whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                  OK
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>

            {/* Forms: Record Movement + Add Ingredient */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <form onSubmit={handleRecordTx} className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
                <h3 className="text-sm font-bold text-stone-900">Record Purchase / Usage / Wastage</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <select
                    aria-label="Select ingredient"
                    value={txDraft.ingredientId}
                    onChange={(e) => setTxDraft((p) => ({ ...p, ingredientId: e.target.value }))}
                    className="min-h-[40px] rounded-xl border border-stone-200 bg-white px-3 text-xs"
                  >
                    {ingredients.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.unit})
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Movement type"
                    value={txDraft.tx_type}
                    onChange={(e) => setTxDraft((p) => ({ ...p, tx_type: e.target.value }))}
                    className="min-h-[40px] rounded-xl border border-stone-200 bg-white px-3 text-xs"
                  >
                    <option value="purchase">Purchase (+)</option>
                    <option value="consumption">Daily Consumption (-)</option>
                    <option value="wastage">Wastage / Spoilage (-)</option>
                    <option value="adjustment">Manual Adjustment (+/-)</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="Quantity"
                    value={txDraft.qty}
                    onChange={(e) => setTxDraft((p) => ({ ...p, qty: e.target.value }))}
                    className="min-h-[40px] rounded-xl border border-stone-200 px-3 text-xs tabular-nums"
                  />
                  <input
                    type="text"
                    placeholder="Note / Invoice ref"
                    value={txDraft.note}
                    onChange={(e) => setTxDraft((p) => ({ ...p, note: e.target.value }))}
                    className="min-h-[40px] rounded-xl border border-stone-200 px-3 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy === 'tx' || !ingredients.length}
                  className={`min-h-[40px] w-full text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  {busy === 'tx' ? 'Saving...' : 'Save Stock Entry'}
                </button>
              </form>

              <form onSubmit={handleAddIngredient} className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
                <h3 className="text-sm font-bold text-stone-900">Add New Ingredient</h3>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Ingredient name"
                    value={newIng.name}
                    onChange={(e) => setNewIng((p) => ({ ...p, name: e.target.value }))}
                    className="col-span-2 min-h-[40px] rounded-xl border border-stone-200 px-3 text-xs"
                  />
                  <select
                    value={newIng.category}
                    onChange={(e) => setNewIng((p) => ({ ...p, category: e.target.value }))}
                    className="min-h-[40px] rounded-xl border border-stone-200 px-3 text-xs"
                  >
                    <option value="grain">Grain</option>
                    <option value="dal_legume">Dal / Legume</option>
                    <option value="vegetable">Vegetable</option>
                    <option value="oil_spice">Oil / Spice</option>
                    <option value="dairy">Dairy</option>
                    <option value="protein">Protein</option>
                    <option value="other">Other</option>
                  </select>
                  <select
                    value={newIng.unit}
                    onChange={(e) => setNewIng((p) => ({ ...p, unit: e.target.value }))}
                    className="min-h-[40px] rounded-xl border border-stone-200 px-3 text-xs"
                  >
                    <option value="kg">kg</option>
                    <option value="L">L</option>
                    <option value="pcs">pcs</option>
                    <option value="dozen">dozen</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Opening stock"
                    value={newIng.current_stock}
                    onChange={(e) => setNewIng((p) => ({ ...p, current_stock: e.target.value }))}
                    className="min-h-[40px] rounded-xl border border-stone-200 px-3 text-xs tabular-nums"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Reorder alert level"
                    value={newIng.reorder_level}
                    onChange={(e) => setNewIng((p) => ({ ...p, reorder_level: e.target.value }))}
                    className="min-h-[40px] rounded-xl border border-stone-200 px-3 text-xs tabular-nums"
                  />
                  <input
                    type="text"
                    placeholder="Supplier name"
                    value={newIng.supplier_name}
                    onChange={(e) => setNewIng((p) => ({ ...p, supplier_name: e.target.value }))}
                    className="min-h-[40px] rounded-xl border border-stone-200 px-3 text-xs"
                  />
                  <input
                    type="date"
                    aria-label="Expiry date"
                    value={newIng.expiry_date}
                    onChange={(e) => setNewIng((p) => ({ ...p, expiry_date: e.target.value }))}
                    className="min-h-[40px] rounded-xl border border-stone-200 px-3 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy === 'add'}
                  className={`min-h-[40px] w-full text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                >
                  {busy === 'add' ? 'Adding...' : 'Add Ingredient'}
                </button>
              </form>
            </div>

            {txs.length > 0 && (
              <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
                <div className="border-b border-stone-200 bg-stone-50 px-5 py-3 text-xs font-bold uppercase tracking-wider text-stone-600">
                  Recent Stock History
                </div>
                <ul className="divide-y divide-stone-100 text-xs">
                  {txs.map((tx) => (
                    <li key={tx.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
                      <div>
                        <strong className="text-stone-900">{tx.ingredient_name}</strong> ·{' '}
                        <span className="capitalize text-stone-600">{tx.tx_type}</span>
                        {tx.note ? ` · ${tx.note}` : ''}
                      </div>
                      <div className="tabular-nums">
                        <span className={tx.delta_qty >= 0 ? 'font-bold text-emerald-700' : 'font-bold text-rose-700'}>
                          {tx.delta_qty >= 0 ? '+' : ''}
                          {tx.delta_qty} {tx.unit}
                        </span>{' '}
                        <span className="text-stone-400">→ {tx.stock_after} ({formatTimestamp(tx.created_at)})</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : tab === 'procurement' ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
              <div className="flex items-start gap-2">
                <ShoppingCart className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <p>
                  <strong>Estimates only:</strong> {proc?.methodology}
                </p>
              </div>
              <GlassSegmented
                ariaLabel="Forecast horizon"
                size="sm"
                value={procDays}
                onChange={setProcDays}
                options={[
                  { value: '1', label: '1d' },
                  { value: '3', label: '3d' },
                  { value: '7', label: '7d' },
                ]}
              />
            </div>

            <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
              {!proc?.items?.length ? (
                <p className="p-8 text-center text-sm text-stone-500">
                  Add ingredients with per-plate rates (or load starter pantry) to compute procurement estimates.
                </p>
              ) : (
                <>
                  <ul className="divide-y divide-stone-100 md:hidden">
                    {proc.items.map((item) => (
                      <li key={item.ingredient_id} className="space-y-1 px-4 py-3 text-xs tabular-nums">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-stone-900">{item.name}</span>
                          <span
                            className={`shrink-0 whitespace-nowrap font-bold ${
                              item.suggested_purchase_qty > 0 ? 'text-emerald-800' : 'text-stone-400'
                            }`}
                          >
                            {item.suggested_purchase_qty > 0
                              ? `Order ${item.suggested_purchase_qty} ${item.unit}`
                              : 'Sufficient'}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-stone-600">
                          <span>Need: {item.estimated_required} {item.unit}</span>
                          <span>Stock: {item.current_stock} {item.unit}</span>
                          {item.estimated_shortage > 0 && (
                            <span className="font-bold text-rose-700">
                              Short: {item.estimated_shortage} {item.unit}
                            </span>
                          )}
                          {item.estimated_cost_paise > 0 && (
                            <span>{formatRupeesFromPaise(item.estimated_cost_paise)}</span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-stone-100 bg-stone-50 text-[10px] uppercase tracking-wider text-stone-500">
                        <tr>
                          <th className="px-4 py-2.5">Ingredient</th>
                          <th className="whitespace-nowrap px-4 py-2.5 text-right">Est. Needed</th>
                          <th className="whitespace-nowrap px-4 py-2.5 text-right">In Stock</th>
                          <th className="whitespace-nowrap px-4 py-2.5 text-right">Est. Shortage</th>
                          <th className="whitespace-nowrap px-4 py-2.5 text-right">Suggested Order</th>
                          <th className="whitespace-nowrap px-4 py-2.5 text-right">Est. Cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 tabular-nums text-stone-700">
                        {proc.items.map((item) => (
                          <tr key={item.ingredient_id}>
                            <td className="px-4 py-2.5 font-semibold text-stone-900">{item.name}</td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right">
                              {item.estimated_required} {item.unit}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right">
                              {item.current_stock} {item.unit}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right">
                              <span className={item.estimated_shortage > 0 ? 'font-bold text-rose-700' : 'text-stone-400'}>
                                {item.estimated_shortage} {item.unit}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-bold text-emerald-800">
                              {item.suggested_purchase_qty > 0 ? `${item.suggested_purchase_qty} ${item.unit}` : 'Sufficient'}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right">
                              {item.estimated_cost_paise > 0 ? formatRupeesFromPaise(item.estimated_cost_paise) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              {proc?.estimated_total_cost_paise > 0 && (
                <div className="flex justify-end border-t border-stone-200 bg-stone-50 px-5 py-3 text-xs font-bold text-stone-900">
                  Total Est. Procurement Cost: {formatRupeesFromPaise(proc.estimated_total_cost_paise)} (est.)
                </div>
              )}
            </div>
          </section>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <form onSubmit={handleSaveHygiene} className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
                <h2 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                  <ClipboardCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  Daily Kitchen Hygiene Checklist
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={hygieneForm.shift}
                    onChange={(e) => setHygieneForm((p) => ({ ...p, shift: e.target.value }))}
                    className="min-h-[38px] rounded-xl border border-stone-200 px-3 text-xs"
                  >
                    <option value="morning">Morning Shift</option>
                    <option value="afternoon">Afternoon Shift</option>
                    <option value="evening">Evening Shift</option>
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Inspector name"
                    value={hygieneForm.inspector_name}
                    onChange={(e) => setHygieneForm((p) => ({ ...p, inspector_name: e.target.value }))}
                    className="min-h-[38px] rounded-xl border border-stone-200 px-3 text-xs"
                  />
                  <input
                    type="number"
                    step="0.5"
                    placeholder="Cold storage °C"
                    value={hygieneForm.storage_temp_c}
                    onChange={(e) => setHygieneForm((p) => ({ ...p, storage_temp_c: e.target.value }))}
                    className="min-h-[38px] rounded-xl border border-stone-200 px-3 text-xs tabular-nums"
                  />
                  <input
                    type="text"
                    placeholder="Prep completed (e.g. 12:15 PM)"
                    value={hygieneForm.prep_completed_at}
                    onChange={(e) => setHygieneForm((p) => ({ ...p, prep_completed_at: e.target.value }))}
                    className="min-h-[38px] rounded-xl border border-stone-200 px-3 text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {HYGIENE_CHECKS.map((chk) => (
                    <label key={chk.key} className="flex cursor-pointer items-center gap-2 rounded-lg bg-stone-50 px-2.5 py-2 text-[11px] font-medium text-stone-700">
                      <input
                        type="checkbox"
                        checked={Boolean(hygieneForm.checks[chk.key])}
                        onChange={(e) =>
                          setHygieneForm((p) => ({
                            ...p,
                            checks: { ...p.checks, [chk.key]: e.target.checked },
                          }))
                        }
                        className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      {chk.label}
                    </label>
                  ))}
                </div>
                <input
                  type="text"
                  placeholder="Inspection notes / corrective action..."
                  value={hygieneForm.notes}
                  onChange={(e) => setHygieneForm((p) => ({ ...p, notes: e.target.value }))}
                  className="min-h-[38px] w-full rounded-xl border border-stone-200 px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy === 'hygiene'}
                  className={`min-h-[40px] w-full text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  {busy === 'hygiene' ? 'Saving...' : 'Save Inspection Log'}
                </button>
              </form>

              <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
                <div className="border-b border-stone-200 bg-stone-50 px-5 py-3 text-xs font-bold uppercase tracking-wider text-stone-600">
                  Inspection History ({hygieneLogs.length})
                </div>
                {hygieneLogs.length === 0 ? (
                  <p className="p-8 text-center text-xs text-stone-500">No hygiene inspections logged yet.</p>
                ) : (
                  <ul className="max-h-[380px] divide-y divide-stone-100 overflow-y-auto text-xs">
                    {hygieneLogs.map((h) => (
                      <li key={h.id} className="space-y-1 px-5 py-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-stone-900">
                            {h.log_date} · <span className="capitalize">{h.shift}</span>
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              h.status === 'passed'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-amber-200 bg-amber-50 text-amber-800'
                            }`}
                          >
                            {h.status === 'passed' ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <AlertTriangle className="h-3 w-3" />
                            )}
                            {h.status === 'passed' ? 'Passed' : 'Attention'}
                          </span>
                        </div>
                        <p className="text-[11px] text-stone-500">
                          Inspector: {h.inspector_name}
                          {h.storage_temp_c != null ? ` · Storage ${h.storage_temp_c}°C` : ''}
                        </p>
                        {h.notes && <p className="text-[11px] text-stone-700">{h.notes}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {allergens?.rows && (
              <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
                <div className="border-b border-stone-200 bg-stone-50 px-5 py-3.5">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                    <ShieldAlert className="h-4 w-4 text-amber-700" aria-hidden="true" />
                    Weekly Allergen Identification Matrix
                  </h3>
                  <p className="mt-0.5 text-xs text-stone-600">{allergens.cross_contamination_note}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-stone-100 text-[10px] uppercase tracking-wider text-stone-500">
                      <tr>
                        <th className="px-4 py-2">Day</th>
                        <th className="px-4 py-2">Breakfast</th>
                        <th className="px-4 py-2">Lunch</th>
                        <th className="px-4 py-2">Snacks</th>
                        <th className="px-4 py-2">Dinner</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {allergens.rows.map((r) => (
                        <tr key={r.weekday}>
                          <td className="px-4 py-2.5 font-bold text-stone-900">{r.day_name}</td>
                          {['breakfast', 'lunch', 'snacks', 'dinner'].map((sl) => (
                            <td key={sl} className="px-4 py-2.5">
                              <div className="flex flex-wrap gap-1">
                                {(r.slots[sl]?.allergens || []).length ? (
                                  r.slots[sl].allergens.map((alg) => (
                                    <span
                                      key={alg}
                                      className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900"
                                    >
                                      {alg}
                                    </span>
                                  ))
                                ) : (
                                  <span className="text-[10px] text-stone-400">None flagged</span>
                                )}
                              </div>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
