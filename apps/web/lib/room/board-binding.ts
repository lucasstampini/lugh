import type { BinaryFileData, BinaryFiles, Collaborator, ExcalidrawImperativeAPI, SocketId } from "@excalidraw/excalidraw/types";
import { generateNKeysBetween } from "fractional-indexing";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

// Liga o Excalidraw às gavetas `board` e `board-assets` do documento da sessão.
//
// Substitui o `ExcalidrawBinding` do y-excalidraw, mantendo o mesmo formato salvo
// (Y.Map { el, pos }, com `pos` = índice fracionário da camada). O diff de lá guardava uma
// cópia paralela da lista e apagava por índice físico; inserir no meio (duplo clique num
// retângulo cria o texto logo depois dele) ou apagar container + texto deixava essa cópia
// errada e a mudança seguinte lançava exceção dentro do render do Excalidraw.
// Aqui o diff lê o próprio Y.Array a cada mudança e trabalha por id.

type SceneElement = { id: string; version: number };

type Board = Y.Array<Y.Map<unknown>>;

type PointerUpdate = { pointer: Collaborator["pointer"]; button: Collaborator["button"] };

function field(value: unknown, key: "id" | "version"): unknown {
  return typeof value === "object" && value !== null && key in value ? (value as Record<string, unknown>)[key] : undefined;
}

function storedPos(item: Y.Map<unknown>): string | null {
  const pos = item.get("pos");
  return typeof pos === "string" && pos !== "" ? pos : null;
}

// Elementos do quadro na ordem das camadas (quem está na frente vem depois).
export function readBoard(board: Board): unknown[] {
  return board
    .toArray()
    .map((item) => ({ pos: storedPos(item) ?? "", el: item.get("el") }))
    .sort((a, b) => (a.pos > b.pos ? 1 : a.pos < b.pos ? -1 : 0))
    .map((item) => item.el);
}

// Índices da maior sequência de posições já em ordem crescente: esses elementos não
// precisam mudar de posição, só os outros são reposicionados entre eles.
function settledIndexes(current: (string | null)[]): Set<number> {
  const tails: number[] = [];
  const previous = current.map(() => -1);

  current.forEach((pos, index) => {
    if (pos === null) return;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((current[tails[middle]] as string) < pos) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous[index] = tails[low - 1];
    tails[low] = index;
  });

  const settled = new Set<number>();
  for (let index = tails.length > 0 ? tails[tails.length - 1] : -1; index !== -1; index = previous[index]) {
    settled.add(index);
  }
  return settled;
}

function assignPositions(current: (string | null)[]): string[] {
  const settled = settledIndexes(current);
  const positions = new Array<string>(current.length);
  let lower: string | null = null;
  let pending: number[] = [];

  const fill = (upper: string | null) => {
    const keys = generateNKeysBetween(lower, upper, pending.length);
    pending.forEach((index, order) => (positions[index] = keys[order]));
    pending = [];
  };

  current.forEach((pos, index) => {
    if (pos === null || !settled.has(index)) {
      pending.push(index);
      return;
    }
    fill(pos);
    positions[index] = pos;
    lower = pos;
  });
  fill(null);

  return positions;
}

// Deixa o Y.Array igual à cena: mesmos elementos, mesmas versões, mesma ordem.
export function syncBoard(board: Board, elements: readonly SceneElement[], origin: unknown): void {
  const run = () => {
    const wanted = new Set(elements.map((element) => element.id));
    const entries = new Map<string, Y.Map<unknown>>();

    // De trás para a frente, um item por vez: apagar não desloca os índices que faltam.
    for (let index = board.length - 1; index >= 0; index--) {
      const item = board.get(index);
      const id = field(item.get("el"), "id");
      if (typeof id !== "string" || !wanted.has(id) || entries.has(id)) board.delete(index, 1);
      else entries.set(id, item);
    }

    const current = elements.map((element) => {
      const entry = entries.get(element.id);
      return entry ? storedPos(entry) : null;
    });
    let positions: string[];
    try {
      positions = assignPositions(current);
    } catch {
      // Posição salva que não é um índice fracionário válido: refaz todas.
      positions = generateNKeysBetween(null, null, elements.length);
    }

    const added: Y.Map<unknown>[] = [];
    elements.forEach((element, index) => {
      const entry = entries.get(element.id);
      if (!entry) {
        added.push(new Y.Map<unknown>([["pos", positions[index]], ["el", { ...element }]]));
        return;
      }
      if (entry.get("pos") !== positions[index]) entry.set("pos", positions[index]);
      if (field(entry.get("el"), "version") !== element.version) entry.set("el", { ...element });
    });
    if (added.length > 0) board.push(added);
  };

  if (board.doc) board.doc.transact(run, origin);
  else run();
}

function sameElements(known: readonly SceneElement[], elements: readonly SceneElement[]): boolean {
  if (known.length !== elements.length) return false;
  return known.every((element, index) => element.id === elements[index].id && element.version === elements[index].version);
}

function isSceneElement(value: unknown): value is SceneElement {
  return typeof field(value, "id") === "string" && typeof field(value, "version") === "number";
}

export class BoardBinding {
  private readonly subscriptions: (() => void)[] = [];
  // Só evita trabalho: o Excalidraw chama onChange a cada movimento do mouse.
  private known: SceneElement[] = [];
  private collaborators = new Map<SocketId, Collaborator>();

  constructor(
    private readonly board: Board,
    private readonly assets: Y.Map<unknown>,
    private readonly api: ExcalidrawImperativeAPI,
    private readonly awareness?: Awareness,
  ) {
    this.subscriptions.push(
      api.onChange((_elements, state, files) => {
        try {
          this.pushScene(files);
        } catch (error) {
          // Nunca deixar o erro subir: o onChange roda dentro do render do Excalidraw e uma
          // exceção aqui desmontaria a sala. A cena volta ao que está no documento.
          console.error("Falha ao sincronizar o quadro", error);
          this.pullScene(new Set());
        }
        this.awareness?.setLocalStateField("selectedElementIds", state.selectedElementIds);
      }),
    );

    const onRemoteElements = (events: Y.YEvent<Y.Array<Y.Map<unknown>> | Y.Map<unknown>>[], transaction: Y.Transaction) => {
      if (transaction.origin === this) return;
      const changed = new Set<string>();
      for (const event of events) {
        if (!(event.target instanceof Y.Map)) continue;
        const id = field(event.target.get("el"), "id");
        if (typeof id === "string") changed.add(id);
      }
      this.pullScene(changed);
    };
    board.observeDeep(onRemoteElements);
    this.subscriptions.push(() => board.unobserveDeep(onRemoteElements));

    const onRemoteFiles = (event: Y.YMapEvent<unknown>, transaction: Y.Transaction) => {
      if (transaction.origin === this) return;
      this.addFiles([...event.keysChanged]);
    };
    assets.observe(onRemoteFiles);
    this.subscriptions.push(() => assets.unobserve(onRemoteFiles));

    if (awareness) {
      const onAwareness = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
        const collaborators = new Map(this.collaborators);
        for (const clientId of [...added, ...updated]) this.setCollaborator(collaborators, clientId);
        for (const clientId of removed) collaborators.delete(String(clientId) as SocketId);
        this.showCollaborators(collaborators);
      };
      awareness.on("change", onAwareness);
      this.subscriptions.push(() => awareness.off("change", onAwareness));
    }

    // Estado inicial: quem entra depois recebe o desenho, as imagens e os cursores.
    this.pullScene(new Set());
    this.addFiles([...assets.keys()]);
    if (awareness) {
      const collaborators = new Map<SocketId, Collaborator>();
      for (const clientId of awareness.getStates().keys()) this.setCollaborator(collaborators, clientId);
      this.showCollaborators(collaborators);
    }
  }

  onPointerUpdate = (payload: PointerUpdate) => {
    this.awareness?.setLocalStateField("pointer", payload.pointer);
    this.awareness?.setLocalStateField("button", payload.button);
  };

  destroy() {
    for (const unsubscribe of this.subscriptions) unsubscribe();
  }

  // Excalidraw -> Yjs
  private pushScene(files: BinaryFiles) {
    const elements = this.api.getSceneElements();
    if (!sameElements(this.known, elements)) {
      syncBoard(this.board, elements, this);
      this.known = elements.map(({ id, version }) => ({ id, version }));
    }

    const added = Object.keys(files).filter((id) => !this.assets.has(id));
    if (added.length > 0) {
      this.assets.doc?.transact(() => {
        for (const id of added) this.assets.set(id, files[id]);
      }, this);
    }
  }

  // Yjs -> Excalidraw. Elementos que não mudaram do outro lado ficam com a versão local.
  private pullScene(changed: Set<string>) {
    const local = new Map(this.api.getSceneElements().map((element) => [element.id, element]));
    const stored = readBoard(this.board).filter(isSceneElement);
    const elements = stored.map((element) => (changed.has(element.id) ? element : (local.get(element.id) ?? element)));

    this.known = stored.map(({ id, version }) => ({ id, version }));
    // O documento só recebe elementos gravados pelo próprio Excalidraw (`syncBoard`).
    this.api.updateScene({ elements: elements as Parameters<ExcalidrawImperativeAPI["updateScene"]>[0]["elements"] });
  }

  private addFiles(ids: string[]) {
    const files = ids.map((id) => this.assets.get(id)).filter((file) => file !== undefined);
    // Idem: as imagens foram gravadas a partir do `files` do Excalidraw.
    if (files.length > 0) this.api.addFiles(files as BinaryFileData[]);
  }

  private setCollaborator(collaborators: Map<SocketId, Collaborator>, clientId: number) {
    const state = this.awareness?.getStates().get(clientId);
    if (!state) return;
    collaborators.set(String(clientId) as SocketId, {
      pointer: state.pointer,
      button: state.button,
      selectedElementIds: state.selectedElementIds,
      username: state.user?.name,
    });
  }

  private showCollaborators(collaborators: Map<SocketId, Collaborator>) {
    if (this.awareness) collaborators.delete(String(this.awareness.clientID) as SocketId);
    this.api.updateScene({ collaborators });
    this.collaborators = collaborators;
  }
}
