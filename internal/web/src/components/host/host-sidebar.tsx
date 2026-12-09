import { cn } from "cn";
import { AlertTriangle, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { teamToneClass } from "@/lib/team-tone";
import type { BuzzEntry, Team } from "@/quiz-wire.gen";
import type { HostCommand } from "@/server-wire";

export interface HostSidebarProps {
  raceEntries: BuzzEntry[];
  teams: Team[];
  onSend: (command: HostCommand) => void;
}

const RaceRow = ({ entry }: { entry: BuzzEntry }) => (
  <TableRow>
    <TableCell numeric>
      <span
        className={cn(
          "font-mono text-xs",
          entry.place === 1
            ? "text-editorial-accent font-semibold"
            : "text-muted-foreground"
        )}
      >
        0{entry.place}
      </span>
    </TableCell>
    <TableCell>
      <span className="inline-flex items-center gap-2 font-medium">
        <span
          className={cn(
            "team-dot size-1.5 shrink-0 rounded-full",
            teamToneClass(entry.color)
          )}
          aria-hidden="true"
        />
        <span className="text-foreground">
          <bdi>{entry.team_name}</bdi>
        </span>
        {entry.suspicious === true && (
          <AlertTriangle
            className="text-editorial-accent size-3.5 shrink-0"
            aria-label="Meget hurtig reaktion"
          />
        )}
      </span>
    </TableCell>
    <TableCell numeric>
      <span className="font-mono text-xs">
        {(entry.fair_ms / 1000).toFixed(3).replace(".", ",")} s
      </span>
    </TableCell>
    <TableCell numeric>
      <span
        className={cn(
          "font-mono text-xs",
          entry.place === 1
            ? "text-editorial-accent uppercase"
            : "text-muted-foreground"
        )}
      >
        {entry.place === 1 ? "Først" : `+${entry.margin_ms} ms`}
      </span>
    </TableCell>
    <TableCell numeric className="hidden xl:table-cell">
      <span className="text-muted-foreground font-mono text-xs">
        {entry.rtt_ms} ms
      </span>
    </TableCell>
  </TableRow>
);

const RaceCard = ({ entries }: { entries: BuzzEntry[] }) => (
  <Card size="sm">
    <CardHeader>
      <CardTitle>Buzzerløb</CardTitle>
    </CardHeader>
    <CardContent>
      {entries.length === 0 ? (
        <p className="text-muted-foreground text-sm">Venter på et buzz…</p>
      ) : (
        <Table>
          <TableCaption className="sr-only">
            Stilling i buzzerløbet, justeret for forsinkelse
          </TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead numeric>#</TableHead>
              <TableHead>Hold</TableHead>
              <TableHead numeric>Tid</TableHead>
              <TableHead numeric>Forspring</TableHead>
              <TableHead numeric className="hidden xl:table-cell">
                Ping
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => (
              <RaceRow key={`${entry.team_id}-${entry.place}`} entry={entry} />
            ))}
          </TableBody>
        </Table>
      )}
    </CardContent>
  </Card>
);

const TeamAdjustActions = ({
  team,
  onSend,
}: {
  team: Team;
  onSend: (command: HostCommand) => void;
}) => (
  <div className="inline-flex items-center gap-1">
    <Button
      variant="outline"
      size="xs"
      aria-label={`Træk 100 point fra ${team.name}`}
      onClick={() => {
        onSend({ type: "adjust_score", team_id: team.id, delta: -100 });
      }}
    >
      −100
    </Button>
    <Button
      variant="secondary"
      size="xs"
      aria-label={`Giv ${team.name} 100 point`}
      onClick={() => {
        onSend({ type: "adjust_score", team_id: team.id, delta: 100 });
      }}
    >
      +100
    </Button>
    <span className="ml-0.5 inline-flex sm:ml-1">
      <Button
        variant="destructive"
        size="icon-xs"
        aria-label={`Fjern ${team.name}`}
        onClick={() => {
          onSend({ type: "remove_team", team_id: team.id });
        }}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </span>
  </div>
);

const TeamRow = ({
  team,
  onSend,
}: {
  team: Team;
  onSend: (command: HostCommand) => void;
}) => (
  <TableRow>
    <TableCell>
      <div className="flex max-w-28 min-w-0 items-center gap-2 xl:max-w-36">
        <span
          className={cn(
            "team-dot size-1.5 shrink-0 rounded-full",
            teamToneClass(team.color),
            !team.connected && "opacity-35"
          )}
          aria-hidden="true"
        />
        <span className="sr-only">{team.connected ? "Online" : "Offline"}</span>
        <span
          className="text-foreground truncate font-medium"
          title={team.name}
        >
          <bdi>{team.name}</bdi>
        </span>
      </div>
    </TableCell>
    <TableCell numeric className="hidden xl:table-cell">
      <span className="text-muted-foreground font-mono text-xs">
        {team.rtt_ms} ms
      </span>
    </TableCell>
    <TableCell numeric>
      <span className="editorial-serif text-foreground text-base">
        {team.score}
      </span>
    </TableCell>
    <TableCell numeric>
      <TeamAdjustActions team={team} onSend={onSend} />
    </TableCell>
  </TableRow>
);

const TeamsCard = ({
  teams,
  onSend,
}: {
  teams: Team[];
  onSend: (command: HostCommand) => void;
}) => (
  <Card size="sm">
    <CardHeader>
      <CardTitle>Hold ({teams.length})</CardTitle>
    </CardHeader>
    <CardContent>
      {teams.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Ingen hold har tilmeldt sig endnu.
        </p>
      ) : (
        <Table>
          <TableCaption className="sr-only">
            Tilsluttede hold og aktuelle point
          </TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Hold</TableHead>
              <TableHead numeric className="hidden xl:table-cell">
                Ping
              </TableHead>
              <TableHead numeric>Point</TableHead>
              <TableHead numeric>Justér</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {teams.map((team) => (
              <TeamRow key={team.id} team={team} onSend={onSend} />
            ))}
          </TableBody>
        </Table>
      )}
    </CardContent>
  </Card>
);

/** Right rail (stacked on phones) showing the live buzzer race and team scores. */
export const HostSidebar = ({
  raceEntries,
  teams,
  onSend,
}: HostSidebarProps) => (
  <aside className="min-w-0 space-y-4" aria-label="Buzzerløb og holdenes point">
    <RaceCard entries={raceEntries} />
    <TeamsCard teams={teams} onSend={onSend} />
  </aside>
);
