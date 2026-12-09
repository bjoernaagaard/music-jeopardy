import { cn } from "cn";
import { Music2 } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { hasText } from "@/lib/format";
import { quizGridColsClass } from "@/lib/team-tone";
import type { ClueID } from "@/quiz-wire.gen";

/** Shared tile shape compatible with both live PublicClue and organizer Clue. */
export interface HostGridClue {
  id?: ClueID;
  points: number;
  prompt: string;
  answer?: string;
  clip?: string;
  daily_double?: boolean;
  used?: boolean;
}

/** Shared category shape for live and organize board grids. */
export interface HostGridCategory {
  name: string;
  clues: HostGridClue[];
}

export interface HostBoardGridProps {
  categories: HostGridCategory[];
  organize: boolean;
  activeClueId?: ClueID;
  onSelectClue: (ci: number, ri: number, clue: HostGridClue) => void;
  onRenameCategory?: (ci: number, name: string) => void;
}

const cluePreview = (clue: HostGridClue) =>
  hasText(clue.answer) && !clue.answer.startsWith("TBD")
    ? clue.answer
    : clue.prompt || "Tomt spørgsmål";

const CategoryRenameInput = ({
  name,
  index,
  onRename,
}: {
  name: string;
  index: number;
  onRename: (ci: number, next: string) => void;
}) => {
  const [draft, setDraft] = useState(name);
  const [lastSynced, setLastSynced] = useState(name);

  if (name !== lastSynced) {
    setDraft(name);
    setLastSynced(name);
  }

  const commit = () => {
    const trimmed = draft.trim();

    if (!trimmed || trimmed === name) {
      setDraft(name);

      return;
    }

    onRename(index, trimmed);
  };

  return (
    <input
      type="text"
      value={draft}
      aria-label={`Navn på kategori ${index + 1}`}
      className="text-foreground hover:border-border focus-visible:border-ring focus-visible:bg-background focus-visible:ring-ring/50 h-8 w-full min-w-0 rounded-md border border-transparent bg-transparent px-1.5 text-center text-base font-semibold tracking-wider uppercase outline-none focus-visible:ring-2 md:text-xs"
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
    />
  );
};

const ClipBadge = ({ clip }: { clip: string | undefined }) => {
  const hasClip = hasText(clip);

  return (
    <span
      className={cn(
        "inline-flex max-w-full min-w-0 items-center gap-1 text-xs leading-tight font-medium",
        hasClip ? "text-studio-live" : "text-muted-foreground/75"
      )}
    >
      {hasClip && <Music2 className="size-3 shrink-0" aria-hidden="true" />}
      <span className="truncate">{hasClip ? clip : "Intet klip"}</span>
    </span>
  );
};

const ClueTileButton = ({
  catName,
  clue,
  organize,
  active,
  onClick,
}: {
  catName: string;
  clue: HostGridClue;
  organize: boolean;
  active: boolean;
  onClick: () => void;
}) => {
  const used = !organize && clue.used === true;
  const preview = cluePreview(clue);

  return (
    <button
      type="button"
      onClick={onClick}
      title={`${catName} ${clue.points}: ${preview}`}
      className={cn(
        "editorial-press group focus-visible:border-ring focus-visible:ring-ring/50 flex w-full min-w-0 flex-col justify-between gap-2 border-b px-3 py-3 text-start outline-none focus-visible:ring-2",
        "border-border/60 min-h-24 items-center border-r text-center",
        used
          ? "bg-transparent opacity-40"
          : "hover:bg-foreground/4 bg-transparent",
        active && "bg-studio-warn-surface/60 border-editorial-accent"
      )}
    >
      <div className="flex w-full items-center justify-center gap-1.5">
        <span
          className={cn(
            "editorial-serif text-foreground text-xl tabular-nums",
            used && "text-muted-foreground line-through"
          )}
        >
          {clue.points}
        </span>
        {clue.daily_double === true && (
          <Badge variant="warning">
            <span>DD</span>
          </Badge>
        )}
      </div>

      <span className="text-muted-foreground group-hover:text-foreground/90 w-full text-xs leading-snug break-words whitespace-normal">
        {preview}
      </span>

      <ClipBadge clip={clue.clip} />
    </button>
  );
};

const CategoryHeaderCell = ({
  cat,
  index,
  organize,
  onRenameCategory,
}: {
  cat: HostGridCategory;
  index: number;
  organize: boolean;
  onRenameCategory: ((ci: number, name: string) => void) | undefined;
}) => {
  const readyClips = cat.clues.filter((clue) => hasText(clue.clip)).length;

  return (
    <div className="border-foreground/20 flex min-h-12 flex-col items-center justify-center gap-1 border-b px-2 py-2.5 text-center">
      {organize && onRenameCategory ? (
        <>
          <CategoryRenameInput
            name={cat.name}
            index={index}
            onRename={onRenameCategory}
          />
          <span className="text-muted-foreground text-xs tabular-nums">
            {readyClips}/{cat.clues.length} klip
          </span>
        </>
      ) : (
        <span className="editorial-kicker text-muted-foreground text-balance">
          {cat.name}
        </span>
      )}
    </div>
  );
};

const DesktopBoardColumns = ({
  categories,
  organize,
  activeClueId,
  onSelectClue,
  onRenameCategory,
}: {
  categories: HostGridCategory[];
  organize: boolean;
  activeClueId: ClueID;
  onSelectClue: (ci: number, ri: number, clue: HostGridClue) => void;
  onRenameCategory: ((ci: number, name: string) => void) | undefined;
}) => {
  const maxRows = Math.max(1, ...categories.map((cat) => cat.clues.length));
  const rowIndices = Array.from({ length: maxRows }, (_unused, idx) => idx);

  return (
    <div
      className={cn(
        "hidden border-t border-l md:grid",
        quizGridColsClass(categories.length)
      )}
    >
      {categories.map((cat, ci) => (
        <CategoryHeaderCell
          key={`head-${cat.name}-${ci}`}
          cat={cat}
          index={ci}
          organize={organize}
          onRenameCategory={onRenameCategory}
        />
      ))}

      {rowIndices.flatMap((ri) =>
        categories.map((cat, ci) => {
          const clue = cat.clues[ri];

          if (!clue) {
            return <div key={`empty-${ci}-${ri}`} />;
          }

          return (
            <div key={`tile-${ci}-${ri}`} className="flex min-w-0">
              <ClueTileButton
                catName={cat.name}
                clue={clue}
                organize={organize}
                active={
                  !organize && clue.id !== undefined && clue.id === activeClueId
                }
                onClick={() => {
                  onSelectClue(ci, ri, clue);
                }}
              />
            </div>
          );
        })
      )}
    </div>
  );
};

const MobileBoardGrid = ({
  categories,
  organize,
  activeClueId,
  onSelectClue,
}: {
  categories: HostGridCategory[];
  organize: boolean;
  activeClueId: ClueID;
  onSelectClue: (ci: number, ri: number, clue: HostGridClue) => void;
}) => {
  const maxRows = Math.max(1, ...categories.map((cat) => cat.clues.length));
  const rowIndices = Array.from({ length: maxRows }, (_unused, idx) => idx);

  return (
    <div
      className={cn(
        "grid border-t border-l md:hidden",
        quizGridColsClass(categories.length)
      )}
    >
      {categories.map((cat, ci) => (
        <div
          key={`mhead-${cat.name}-${ci}`}
          className="border-foreground/20 flex min-h-12 min-w-0 items-center justify-center border-r border-b px-0.5 py-1.5 text-center"
        >
          <span className="text-muted-foreground text-xs leading-tight font-medium break-words hyphens-auto">
            {cat.name}
          </span>
        </div>
      ))}

      {rowIndices.flatMap((ri) =>
        categories.map((cat, ci) => {
          const clue = cat.clues[ri];

          if (!clue) {
            return (
              <div key={`mempty-${ci}-${ri}`} className="border-r border-b" />
            );
          }

          const used = !organize && clue.used === true;

          const active =
            !organize && clue.id !== undefined && clue.id === activeClueId;

          return (
            <button
              key={`mtile-${ci}-${ri}`}
              type="button"
              aria-label={`${cat.name} ${clue.points}`}
              onClick={() => {
                onSelectClue(ci, ri, clue);
              }}
              className={cn(
                "editorial-press focus-visible:ring-ring/50 editorial-serif flex min-h-14 min-w-0 items-center justify-center border-r border-b text-lg tabular-nums outline-none focus-visible:ring-2",
                used
                  ? "text-muted-foreground line-through opacity-40"
                  : "text-foreground",
                active && "bg-studio-warn-surface/60 border-editorial-accent"
              )}
            >
              {clue.points}
            </button>
          );
        })
      )}
    </div>
  );
};

/** Responsive Jeopardy board: points-only grid on phones, full tiles with answers on md+. */
export const HostBoardGrid = ({
  categories,
  organize,
  activeClueId = "",
  onSelectClue,
  onRenameCategory,
}: HostBoardGridProps) => {
  if (categories.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">Ingen kategorier endnu.</p>
    );
  }

  return (
    <div className="min-w-0">
      <MobileBoardGrid
        categories={categories}
        organize={organize}
        activeClueId={activeClueId}
        onSelectClue={onSelectClue}
      />
      <DesktopBoardColumns
        categories={categories}
        organize={organize}
        activeClueId={activeClueId}
        onSelectClue={onSelectClue}
        onRenameCategory={onRenameCategory}
      />
    </div>
  );
};
