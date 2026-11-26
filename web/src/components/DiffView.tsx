/**
 * Vue comparative avant / après. Les suppressions sont barrées (<del>), les
 * ajouts soulignés (<ins>) : l'information ne repose pas sur la couleur seule.
 */
import type { SegmentDiff } from "../types";

export function DiffView({ diff }: { diff: SegmentDiff[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <h3 className="mb-2 font-semibold">Avant</h3>
        <div className="editeur-typo min-h-24 rounded-lg border border-slate-300 bg-white">
          {diff.map((s, i) =>
            s.type === "added" ? null : s.type === "removed" ? (
              <del key={i} className="rounded bg-red-100 text-red-900 decoration-red-800">
                {s.value}
              </del>
            ) : (
              <span key={i}>{s.value}</span>
            ),
          )}
        </div>
      </div>
      <div>
        <h3 className="mb-2 font-semibold">Après</h3>
        <div className="editeur-typo min-h-24 rounded-lg border border-slate-300 bg-white">
          {diff.map((s, i) =>
            s.type === "removed" ? null : s.type === "added" ? (
              <ins key={i} className="rounded bg-green-100 text-green-900 underline decoration-green-800">
                {s.value}
              </ins>
            ) : (
              <span key={i}>{s.value}</span>
            ),
          )}
        </div>
      </div>
    </div>
  );
}
