import { Upload } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { uploadMediaClip } from "@/host-quiz-api";
import type { Clue } from "@/quiz-wire.gen";
import type { MediaFile } from "@/server-wire";

export interface EditingClueTarget {
  ci: number;
  ri: number;
  categoryName: string;
  clue: Clue;
}

export interface HostClueSheetProps {
  target: EditingClueTarget | null;
  media: MediaFile[];
  onClose: () => void;
  onMediaUpdated: (media: MediaFile[]) => void;
  onSave: (ci: number, ri: number, updated: Clue) => Promise<boolean>;
}

type AudioUploadTarget = "clue" | "answer";

const useMediaUploader = ({
  audioTarget,
  onMediaUpdated,
  onSelectClueClip,
  onSelectAnswerClip,
  onSelectAnswerImage,
}: {
  audioTarget: AudioUploadTarget;
  onMediaUpdated: (media: MediaFile[]) => void;
  onSelectClueClip: (name: string) => void;
  onSelectAnswerClip: (name: string) => void;
  onSelectAnswerImage: (name: string) => void;
}) => {
  const [trimStart, setTrimStart] = useState("");
  const [trimDuration, setTrimDuration] = useState("");
  const [uploadStatus, setUploadStatus] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const upload = async () => {
    const file = fileRef.current?.files?.[0];

    if (!file) {
      setUploadStatus("Vælg først en lyd- eller billedfil.");

      return;
    }

    const form = new FormData();
    form.append("file", file);

    if (trimStart.trim()) {
      form.append("start_sec", trimStart.trim());
    }

    if (trimDuration.trim()) {
      form.append("duration_sec", trimDuration.trim());
    }

    setUploading(true);
    setUploadStatus("Uploader og behandler medie…");
    const uploaded = await uploadMediaClip(form);
    setUploading(false);

    if (!uploaded.ok) {
      setUploadStatus(`Upload mislykkedes: ${uploaded.message}`);

      return;
    }

    const saved = uploaded.body.file;
    onMediaUpdated(uploaded.body.media);

    if (saved.kind === "image") {
      onSelectAnswerImage(saved.name);
    } else if (audioTarget === "answer") {
      onSelectAnswerClip(saved.name);
    } else {
      onSelectClueClip(saved.name);
    }

    setUploadStatus(
      `${saved.name} uploadet (${Math.round(saved.bytes / 1024)} KB). Gem spørgsmålet for at vedhæfte.`
    );
  };

  return {
    fileRef,
    trimStart,
    handleTrimStartChange: setTrimStart,
    trimDuration,
    handleTrimDurationChange: setTrimDuration,
    uploadStatus,
    uploading,
    upload,
  };
};

const AudioPreviewRow = ({ label, clip }: { label: string; clip: string }) => (
  <>
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-foreground font-semibold">{label}</span>
      <span className="text-muted-foreground truncate">
        {clip || "Intet valgt"}
      </span>
    </div>
    {clip ? (
      <audio
        key={clip}
        controls
        preload="none"
        src={`/media/${encodeURIComponent(clip)}`}
        className="h-9 w-full"
      >
        <track kind="captions" />
      </audio>
    ) : (
      <p className="text-muted-foreground text-xs">
        Vælg eller upload et lydklip for at lytte til det her.
      </p>
    )}
  </>
);

const MediaUploadSection = ({
  clip,
  answerClip,
  answerImage,
  onMediaUpdated,
  onSelectClueClip,
  onSelectAnswerClip,
  onSelectAnswerImage,
}: {
  clip: string;
  answerClip: string;
  answerImage: string;
  onMediaUpdated: (media: MediaFile[]) => void;
  onSelectClueClip: (name: string) => void;
  onSelectAnswerClip: (name: string) => void;
  onSelectAnswerImage: (name: string) => void;
}) => {
  const [audioTarget, setAudioTarget] = useState<AudioUploadTarget>("clue");

  const uploader = useMediaUploader({
    audioTarget,
    onMediaUpdated,
    onSelectClueClip,
    onSelectAnswerClip,
    onSelectAnswerImage,
  });

  return (
    <div className="bg-background/60 space-y-3 rounded-xl border border-dashed p-3.5">
      <AudioPreviewRow label="Spørgsmålsklip (forhør)" clip={clip} />
      {answerClip && (
        <>
          <Separator />
          <AudioPreviewRow label="Svarklip (forhør)" clip={answerClip} />
        </>
      )}
      {answerImage && (
        <>
          <Separator />
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-foreground font-semibold">
                Svarbillede (forhåndsvisning)
              </span>
              <span className="text-muted-foreground truncate">
                {answerImage}
              </span>
            </div>
            <img
              src={`/media/${encodeURIComponent(answerImage)}`}
              alt="Forhåndsvisning af svarbillede"
              className="bg-card max-h-36 w-full rounded-xs border object-contain p-1"
            />
          </div>
        </>
      )}
      <Separator />
      <MediaUploadForm
        audioTarget={audioTarget}
        onAudioTargetChange={setAudioTarget}
        uploader={uploader}
      />
    </div>
  );
};

const AudioTrimInputs = ({
  trimStart,
  trimDuration,
  onTrimStartChange,
  onTrimDurationChange,
}: {
  trimStart: string;
  trimDuration: string;
  onTrimStartChange: (value: string) => void;
  onTrimDurationChange: (value: string) => void;
}) => (
  <div className="grid grid-cols-2 gap-2.5">
    <div className="space-y-1.5">
      <Label htmlFor="up-start">Lydstart (valgfri)</Label>
      <Input
        id="up-start"
        placeholder="0:30"
        value={trimStart}
        onChange={(event) => {
          onTrimStartChange(event.target.value);
        }}
      />
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="up-dur">Lydlængde i sek. (valgfri)</Label>
      <Input
        id="up-dur"
        placeholder="25"
        value={trimDuration}
        onChange={(event) => {
          onTrimDurationChange(event.target.value);
        }}
      />
    </div>
  </div>
);

const MediaUploadForm = ({
  audioTarget,
  onAudioTargetChange,
  uploader,
}: {
  audioTarget: AudioUploadTarget;
  onAudioTargetChange: (value: AudioUploadTarget) => void;
  uploader: ReturnType<typeof useMediaUploader>;
}) => (
  <div className="space-y-2.5">
    <p className="text-foreground text-xs font-semibold">
      Upload lydklip eller svarbillede
    </p>
    <div className="space-y-1.5">
      <Label htmlFor="up-file">
        Lyd (.mp3, .wav, .m4a, .ogg, .opus) eller billede (.png, .jpg, .webp)
      </Label>
      <Input
        ref={uploader.fileRef}
        id="up-file"
        type="file"
        accept=".mp3,.wav,.m4a,.ogg,.opus,.png,.jpg,.jpeg,.webp,.avif,.gif,audio/*,image/*"
      />
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="up-target">Vedhæft uploadet lyd til</Label>
      <select
        id="up-target"
        value={audioTarget}
        onChange={(event) => {
          onAudioTargetChange(
            event.target.value === "answer" ? "answer" : "clue"
          );
        }}
        className="border-input bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-lg border px-2.5 text-base outline-none focus-visible:ring-3 md:text-sm"
      >
        <option value="clue">Spørgsmålets lydklip</option>
        <option value="answer">Svarets lydklip (afspilles ved svar)</option>
      </select>
    </div>
    <AudioTrimInputs
      trimStart={uploader.trimStart}
      trimDuration={uploader.trimDuration}
      onTrimStartChange={uploader.handleTrimStartChange}
      onTrimDurationChange={uploader.handleTrimDurationChange}
    />
    <Button
      type="button"
      variant="secondary"
      disabled={uploader.uploading}
      onClick={() => {
        void uploader.upload();
      }}
    >
      <Upload aria-hidden="true" />
      <span>
        {uploader.uploading ? "Uploader…" : "Upload og vedhæft medie"}
      </span>
    </Button>
    {uploader.uploadStatus && (
      <output className="text-muted-foreground block text-xs">
        {uploader.uploadStatus}
      </output>
    )}
  </div>
);

const ClueTextFields = ({
  categoryName,
  points,
  dailyDouble,
  prompt,
  answer,
  onPointsChange,
  onDailyDoubleChange,
  onPromptChange,
  onAnswerChange,
}: {
  categoryName: string;
  points: string;
  dailyDouble: boolean;
  prompt: string;
  answer: string;
  onPointsChange: (value: string) => void;
  onDailyDoubleChange: (checked: boolean) => void;
  onPromptChange: (value: string) => void;
  onAnswerChange: (value: string) => void;
}) => (
  <>
    <div className="grid grid-cols-2 gap-3">
      <div className="space-y-1.5">
        <Label htmlFor="ed-category">Kategori</Label>
        <Input id="ed-category" value={categoryName} readOnly />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ed-points">Point</Label>
        <Input
          id="ed-points"
          type="number"
          min={50}
          step={50}
          required
          value={points}
          onChange={(event) => {
            onPointsChange(event.target.value);
          }}
        />
      </div>
    </div>

    <div className="bg-secondary/30 flex items-center justify-between rounded-lg border px-3 py-2.5">
      <Label htmlFor="ed-daily-double">Daily Double</Label>
      <Switch
        id="ed-daily-double"
        checked={dailyDouble}
        onCheckedChange={onDailyDoubleChange}
      />
    </div>

    <div className="space-y-1.5">
      <Label htmlFor="ed-prompt">Tekst på projektoren (vises for alle)</Label>
      <Textarea
        id="ed-prompt"
        placeholder="Nævn kunstneren og den originale sang"
        value={prompt}
        onChange={(event) => {
          onPromptChange(event.target.value);
        }}
      />
    </div>

    <div className="space-y-1.5">
      <Label htmlFor="ed-answer">Facit til værten (privat)</Label>
      <Textarea
        id="ed-answer"
        placeholder="Kunstner — Sangtitel"
        value={answer}
        onChange={(event) => {
          onAnswerChange(event.target.value);
        }}
      />
    </div>
  </>
);

const MediaSelectField = ({
  id,
  label,
  emptyLabel,
  value,
  files,
  onChange,
}: {
  id: string;
  label: string;
  emptyLabel: string;
  value: string;
  files: MediaFile[];
  onChange: (value: string) => void;
}) => {
  const known = !value || files.some((file) => file.name === value);

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        className="border-input bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-lg border px-2.5 text-base outline-none focus-visible:ring-3 md:text-sm"
      >
        <option value="">{emptyLabel}</option>
        {!known && (
          <option value={value}>{value} (findes ikke i game-media)</option>
        )}
        {files.map((file) => (
          <option key={file.name} value={file.name}>
            {file.name} ({Math.round(file.bytes / 1024)} KB)
          </option>
        ))}
      </select>
    </div>
  );
};

const ClueEditorHeader = ({
  categoryName,
  points,
}: {
  categoryName: string;
  points: number;
}) => (
  <div className="border-b">
    <SheetHeader>
      <SheetTitle>
        {categoryName} · {points} point
      </SheetTitle>
      <SheetDescription>
        Opdater spørgsmålsteksten, det private facit eller svarets lyd og
        billede.
      </SheetDescription>
    </SheetHeader>
  </div>
);

const ClueEditorFooter = ({
  saving,
  onClose,
}: {
  saving: boolean;
  onClose: () => void;
}) => (
  <div className="border-t">
    <SheetFooter>
      <div className="flex w-full items-center justify-between gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Annuller
        </Button>
        <Button type="submit" form="clue-editor-form" disabled={saving}>
          {saving ? "Gemmer…" : "Gem spørgsmål"}
        </Button>
      </div>
    </SheetFooter>
  </div>
);

const ClueMediaSelectors = ({
  clip,
  answerClip,
  answerImage,
  media,
  onClipChange,
  onAnswerClipChange,
  onAnswerImageChange,
}: {
  clip: string;
  answerClip: string;
  answerImage: string;
  media: MediaFile[];
  onClipChange: (value: string) => void;
  onAnswerClipChange: (value: string) => void;
  onAnswerImageChange: (value: string) => void;
}) => {
  const audioFiles = media.filter((file) => file.kind === "audio");
  const imageFiles = media.filter((file) => file.kind === "image");

  return (
    <>
      <MediaSelectField
        id="ed-clip"
        label="Spørgsmålets lydklip"
        emptyLabel="(Ingen spørgsmålslyd)"
        value={clip}
        files={audioFiles}
        onChange={onClipChange}
      />
      <MediaSelectField
        id="ed-answer-clip"
        label="Svarets lydklip (afspilles ved svar)"
        emptyLabel="(Ingen svarlyd)"
        value={answerClip}
        files={audioFiles}
        onChange={onAnswerClipChange}
      />
      <MediaSelectField
        id="ed-answer-image"
        label="Svarbillede (vises ved svar)"
        emptyLabel="(Intet svarbillede)"
        value={answerImage}
        files={imageFiles}
        onChange={onAnswerImageChange}
      />
    </>
  );
};

const useClueEditorFields = (
  target: EditingClueTarget,
  onClose: () => void,
  onSave: (ci: number, ri: number, updated: Clue) => Promise<boolean>
) => {
  const [points, setPoints] = useState(String(target.clue.points));

  const [dailyDouble, setDailyDouble] = useState(
    Boolean(target.clue.daily_double)
  );

  const [prompt, setPrompt] = useState(target.clue.prompt);
  const [answer, setAnswer] = useState(target.clue.answer);
  const [clip, setClip] = useState(target.clue.clip ?? "");
  const [answerClip, setAnswerClip] = useState(target.clue.answer_clip ?? "");

  const [answerImage, setAnswerImage] = useState(
    target.clue.answer_image ?? ""
  );

  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);

    const ok = await onSave(target.ci, target.ri, {
      ...target.clue,
      points: Math.max(50, Math.trunc(Number(points)) || target.clue.points),
      daily_double: dailyDouble,
      prompt: prompt.trim(),
      answer: answer.trim(),
      clip,
      answer_clip: answerClip,
      answer_image: answerImage,
    });

    setSaving(false);

    if (ok) {
      onClose();
    }
  };

  return {
    points,
    handlePointsChange: setPoints,
    dailyDouble,
    handleDailyDoubleChange: setDailyDouble,
    prompt,
    handlePromptChange: setPrompt,
    answer,
    handleAnswerChange: setAnswer,
    clip,
    handleClipChange: setClip,
    answerClip,
    handleAnswerClipChange: setAnswerClip,
    answerImage,
    handleAnswerImageChange: setAnswerImage,
    saving,
    handleSubmit,
  };
};

const ClueEditorForm = ({
  target,
  media,
  onClose,
  onMediaUpdated,
  onSave,
}: {
  target: EditingClueTarget;
  media: MediaFile[];
  onClose: () => void;
  onMediaUpdated: (media: MediaFile[]) => void;
  onSave: (ci: number, ri: number, updated: Clue) => Promise<boolean>;
}) => {
  const form = useClueEditorFields(target, onClose, onSave);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ClueEditorHeader
        categoryName={target.categoryName}
        points={target.clue.points}
      />
      <form
        id="clue-editor-form"
        onSubmit={(event) => {
          void form.handleSubmit(event);
        }}
        className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4"
      >
        <ClueTextFields
          categoryName={target.categoryName}
          points={form.points}
          dailyDouble={form.dailyDouble}
          prompt={form.prompt}
          answer={form.answer}
          onPointsChange={form.handlePointsChange}
          onDailyDoubleChange={form.handleDailyDoubleChange}
          onPromptChange={form.handlePromptChange}
          onAnswerChange={form.handleAnswerChange}
        />
        <ClueMediaSelectors
          clip={form.clip}
          answerClip={form.answerClip}
          answerImage={form.answerImage}
          media={media}
          onClipChange={form.handleClipChange}
          onAnswerClipChange={form.handleAnswerClipChange}
          onAnswerImageChange={form.handleAnswerImageChange}
        />
        <MediaUploadSection
          clip={form.clip}
          answerClip={form.answerClip}
          answerImage={form.answerImage}
          onMediaUpdated={onMediaUpdated}
          onSelectClueClip={form.handleClipChange}
          onSelectAnswerClip={form.handleAnswerClipChange}
          onSelectAnswerImage={form.handleAnswerImageChange}
        />
      </form>
      <ClueEditorFooter saving={form.saving} onClose={onClose} />
    </div>
  );
};

/** Slide-over Base UI Sheet for editing one quiz clue and uploading or previewing its clip. */
export const HostClueSheet = ({
  target,
  media,
  onClose,
  onMediaUpdated,
  onSave,
}: HostClueSheetProps) => (
  <Sheet
    open={target !== null}
    onOpenChange={(open) => {
      if (!open) {
        onClose();
      }
    }}
  >
    <SheetContent side="right">
      {target && (
        <ClueEditorForm
          key={`${target.ci}-${target.ri}`}
          target={target}
          media={media}
          onClose={onClose}
          onMediaUpdated={onMediaUpdated}
          onSave={onSave}
        />
      )}
    </SheetContent>
  </Sheet>
);
