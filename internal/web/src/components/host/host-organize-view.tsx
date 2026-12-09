import { Plus, Radio } from "lucide-react";

import { HostBoardGrid } from "@/components/host/host-board-grid";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatCount, hasText } from "@/lib/format";
import type { Board } from "@/quiz-wire.gen";

export interface HostOrganizeViewProps {
  quiz: Board | null;
  error: string;
  onSelectTile: (ci: number, ri: number) => void;
  onRenameCategory: (ci: number, name: string) => void;
  onAddCategory: () => void;
  onGoLive: () => void;
}

const summarizeQuiz = (quiz: Board) => {
  const clues = quiz.categories.flatMap((cat) => cat.clues);
  const clips = clues.filter((clue) => hasText(clue.clip)).length;

  const answers = clues.filter(
    (clue) => clue.answer !== "" && !clue.answer.startsWith("TBD")
  ).length;

  return `${formatCount(quiz.categories.length, "kategori", "kategorier")} · ${clips}/${clues.length} klip · ${answers}/${clues.length} svar udfyldt`;
};

/** Organize workspace card for editing categories, clue copy, and attached audio clips. */
export const HostOrganizeView = ({
  quiz,
  error,
  onSelectTile,
  onRenameCategory,
  onAddCategory,
  onGoLive,
}: HostOrganizeViewProps) => (
  <Card>
    <CardHeader>
      <CardTitle>Rediger quiz</CardTitle>
      <CardDescription>
        <span className="tabular-nums">
          {error || (quiz ? summarizeQuiz(quiz) : "Indlæser quiz…")}
        </span>
      </CardDescription>
      <CardAction>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onAddCategory} disabled={!quiz}>
            <Plus aria-hidden="true" />
            <span>Tilføj kategori</span>
          </Button>
          <Button onClick={onGoLive}>
            <Radio aria-hidden="true" />
            <span>Gå til live-showet</span>
          </Button>
        </div>
      </CardAction>
    </CardHeader>
    <CardContent>
      {quiz ? (
        <HostBoardGrid
          categories={quiz.categories}
          organize
          onSelectClue={(ci, ri) => {
            onSelectTile(ci, ri);
          }}
          onRenameCategory={onRenameCategory}
        />
      ) : (
        <p className="text-muted-foreground text-sm">
          {error || "Indlæser quiztavlen…"}
        </p>
      )}
    </CardContent>
  </Card>
);
