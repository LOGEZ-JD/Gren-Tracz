// src/Components/InputPanel.jsx
import React from "react";
import { motion } from "framer-motion";

/**
 * InputPanel
 * - props: inputs, setInputs
 *
 * This component uses soft pastel gradients and readable text.
 * Controls call setInputs with partial updates.
 */

export default function InputPanel({ inputs, setInputs }) {
  // small update helper
  const update = (patch) => setInputs((s) => ({ ...s, ...patch }));

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold text-slate-800">Your weekly inputs</h3>

      {/* transport slider */}
      <div className="space-y-1">
        <label className="text-sm text-slate-700">Daily transport (km)</label>
        <div className="flex items-center gap-4">
          <input
            type="range"
            min="0"
            max="200"
            value={inputs.transportKm}
            onChange={(e) => update({ transportKm: Number(e.target.value) })}
            className="w-full soft-input-range"
            aria-label="daily transport km"
          />
          <div className="text-sm w-20 text-slate-700">{inputs.transportKm} km/day</div>
        </div>
      </div>

      {/* transport mode */}
      <div>
        <label className="text-sm text-slate-700 block mb-1">Transport mode</label>
        <select
          value={inputs.transportMode}
          onChange={(e) => update({ transportMode: e.target.value })}
          className="w-full py-2 px-3 rounded-lg soft-input text-slate-800"
        >
          <option value="car">Car</option>
          <option value="bike">Bike</option>
          <option value="public">Public Transport</option>
          <option value="walk">Walk</option>
          <option value="other">Other</option>
        </select>
      </div>

      {/* numeric inputs */}
      <div>
        <label className="text-sm text-slate-700 block mb-1">Meat meals per week</label>
        <input
          type="number"
          min="0"
          value={inputs.meatMealsPerWeek}
          onChange={(e) => update({ meatMealsPerWeek: Number(e.target.value) })}
          className="w-full py-2 px-3 rounded-lg soft-input text-slate-800"
        />
      </div>

      <div>
        <label className="text-sm text-slate-700 block mb-1">Single-use plastics / week</label>
        <input
          type="number"
          min="0"
          value={inputs.singleUsePlasticsPerWeek}
          onChange={(e) => update({ singleUsePlasticsPerWeek: Number(e.target.value) })}
          className="w-full py-2 px-3 rounded-lg soft-input text-slate-800"
        />
      </div>

      <div>
        <label className="text-sm text-slate-700 block mb-1">Electricity (kWh / month)</label>
        <input
          type="number"
          min="0"
          value={inputs.electricityKwhPerMonth}
          onChange={(e) => update({ electricityKwhPerMonth: Number(e.target.value) })}
          className="w-full py-2 px-3 rounded-lg soft-input text-slate-800"
        />
      </div>

      {/* toggles */}
      <div className="flex flex-col gap-2 pt-2">
        <label className="inline-flex items-center gap-2">
          <input
            type="checkbox"
            checked={inputs.reusableBottle}
            onChange={(e) => update({ reusableBottle: e.target.checked })}
            className="soft-checkbox"
          />
          <span className="text-sm text-slate-700">Reusable bottle</span>
        </label>

        <label className="inline-flex items-center gap-2">
          <input
            type="checkbox"
            checked={inputs.reusableBag}
            onChange={(e) => update({ reusableBag: e.target.checked })}
            className="soft-checkbox"
          />
          <span className="text-sm text-slate-700">Reusable bag</span>
        </label>

        <label className="inline-flex items-center gap-2">
          <input
            type="checkbox"
            checked={inputs.solarAtHome}
            onChange={(e) => update({ solarAtHome: e.target.checked })}
            className="soft-checkbox"
          />
          <span className="text-sm text-slate-700">I have/plan home solar</span>
        </label>
      </div>

      {/* small helper / credit line */}
      <div className="text-xs text-slate-500 pt-2">
        Tip: slide the transport control to quickly see impact changes.
      </div>
    </div>
  );
}
