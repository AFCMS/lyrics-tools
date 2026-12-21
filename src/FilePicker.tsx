import { useId, useRef, useState } from "react";

interface FilePickerProps {
  kind: "media" | "lyrics";
  accept: string;
  hint: string;
  name?: string;
  error?: string;
  onFile: (file: File) => void;
}

export function FilePicker({ kind, accept, hint, name, error, onFile }: FilePickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [dragging, setDragging] = useState(false);
  const label = kind === "media" ? "Media file" : "Lyrics file";

  return (
    <div className="file-source">
      <div
        className="file-picker"
        data-dragging={dragging}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (
            !(event.relatedTarget instanceof Node) ||
            !event.currentTarget.contains(event.relatedTarget)
          ) {
            setDragging(false);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files[0];
          if (file) onFile(file);
        }}
      >
        <span className="file-icon" aria-hidden="true">
          {kind === "media" ? <span className="play-icon" /> : <span className="sheet-icon" />}
        </span>
        <div className="file-details">
          <h2>{label}</h2>
          <p id={id} title={name}>
            {name ?? hint}
          </p>
        </div>
        <input
          ref={input}
          type="file"
          accept={accept}
          aria-label={label}
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) onFile(file);
          }}
        />
        <button
          type="button"
          className="pick-button"
          aria-describedby={id}
          onClick={() => input.current?.click()}
        >
          <span aria-hidden="true">+</span> Open {kind}
        </button>
      </div>
      {error && (
        <p className="file-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
