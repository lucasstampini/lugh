/**
 * Testes de lib/room/board-binding.ts (a parte que leva a cena do Excalidraw para o Yjs)
 *
 * O que cobre: os caminhos em que o binding antigo (y-excalidraw) lançava exceção ou
 * apagava o elemento errado: texto vinculado criado por duplo clique (entra no meio da
 * lista, logo depois do container), cópia de elemento, e apagar container + texto quando a
 * ordem física do Y.Array é diferente da ordem das camadas.
 *
 * Por que importa: uma exceção aqui acontece dentro do render do Excalidraw. Sem proteção,
 * ela desmontava a sala inteira e derrubava a chamada de vídeo.
 *
 * Rodar só este arquivo: npx vitest run lib/room/board-binding.test.ts
 */
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { readBoard, syncBoard } from "./board-binding";
import { getBoard } from "./collab";

type El = { id: string; version: number };

const ORIGIN = { binding: "teste" };

function el(id: string, version = 1): El {
  return { id, version };
}

function setup() {
  const ydoc = new Y.Doc();
  const board = getBoard(ydoc);
  const sync = (...elements: El[]) => syncBoard(board, elements, ORIGIN);
  const ids = () => readBoard(board).map((element) => (element as El).id);
  const positions = () => Object.fromEntries(board.toArray().map((item) => [(item.get("el") as El).id, item.get("pos")]));
  return { ydoc, board, sync, ids, positions };
}

describe("syncBoard", () => {
  it("grava os elementos na ordem das camadas", () => {
    const { sync, ids } = setup();

    sync(el("a"), el("b"), el("c"));

    expect(ids()).toEqual(["a", "b", "c"]);
  });

  it("duplo clique num retângulo fora do topo: o texto entra logo depois do container", () => {
    const { sync, ids } = setup();
    sync(el("r"), el("s"));

    // O Excalidraw insere o texto vinculado depois do container e mexe no container.
    sync(el("r", 2), el("texto-r"), el("s"));

    expect(ids()).toEqual(["r", "texto-r", "s"]);
  });

  it("duas inserções seguidas no meio não lançam erro (era o 'a2 >= a1')", () => {
    const { sync, ids } = setup();
    sync(el("r"), el("s"));
    sync(el("r", 2), el("texto-r"), el("s"));

    sync(el("r", 2), el("texto-r"), el("novo"), el("s"));

    expect(ids()).toEqual(["r", "texto-r", "novo", "s"]);
  });

  it("duplicar um elemento e dar duplo clique na cópia", () => {
    const { sync, ids } = setup();
    sync(el("a"), el("b"), el("c"));
    sync(el("a"), el("a2"), el("b"), el("c"));

    sync(el("a"), el("a2", 2), el("texto-a2"), el("b"), el("c"));

    expect(ids()).toEqual(["a", "a2", "texto-a2", "b", "c"]);
  });

  it("apagar container e texto não leva o vizinho junto", () => {
    const { sync, ids } = setup();
    sync(el("r"), el("s"));
    // No Y.Array o texto fica fisicamente no fim, mas na ordem das camadas fica entre r e s.
    sync(el("r", 2), el("texto-r"), el("s"));

    sync(el("s"));

    expect(ids()).toEqual(["s"]);
  });

  it("depois de apagar, o vizinho continua editável (não vira fantasma)", () => {
    const { sync, board } = setup();
    sync(el("r"), el("s"));
    sync(el("r", 2), el("texto-r"), el("s"));
    sync(el("s"));

    sync(el("s", 2), el("texto-s"));

    expect(readBoard(board)).toEqual([el("s", 2), el("texto-s")]);
  });

  it("atualiza só o elemento cuja versão mudou", () => {
    const { sync, board } = setup();
    sync(el("a"), el("b"));
    const before = board.toArray().map((item) => item.get("el"));

    sync(el("a"), el("b", 2));

    const after = board.toArray().map((item) => item.get("el"));
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toEqual(el("b", 2));
  });

  it("mandar um elemento para trás muda só a posição dele", () => {
    const { sync, ids, positions } = setup();
    sync(el("a"), el("b"), el("c"), el("d"));
    const before = positions();

    sync(el("d"), el("a"), el("b"), el("c"));

    const after = positions();
    expect(ids()).toEqual(["d", "a", "b", "c"]);
    expect(after.a).toBe(before.a);
    expect(after.b).toBe(before.b);
    expect(after.c).toBe(before.c);
    expect(after.d).not.toBe(before.d);
  });

  it("conserta posições repetidas (dois participantes inserindo no mesmo lugar)", () => {
    const { sync, ids, board, positions } = setup();
    for (const id of ["a", "b", "c"]) {
      board.push([new Y.Map<unknown>([["pos", "a1"], ["el", el(id)]])]);
    }

    sync(el("c"), el("b"), el("a"));

    expect(ids()).toEqual(["c", "b", "a"]);
    expect(new Set(Object.values(positions())).size).toBe(3);
  });

  it("recupera um documento com posição inválida", () => {
    const { sync, ids, board } = setup();
    board.push([new Y.Map<unknown>([["pos", "não é índice"], ["el", el("a")]])]);
    board.push([new Y.Map<unknown>([["el", el("b")]])]);

    sync(el("a"), el("b"), el("c"));

    expect(ids()).toEqual(["a", "b", "c"]);
  });

  it("remove entradas repetidas do mesmo elemento", () => {
    const { sync, board } = setup();
    board.push([new Y.Map<unknown>([["pos", "a0"], ["el", el("a")]])]);
    board.push([new Y.Map<unknown>([["pos", "a1"], ["el", el("a")]])]);

    sync(el("a"));

    expect(board.length).toBe(1);
  });

  it("não abre transação quando nada mudou", () => {
    const { sync, ydoc } = setup();
    sync(el("a"), el("b"));
    let updates = 0;
    ydoc.on("update", () => updates++);

    sync(el("a"), el("b"));

    expect(updates).toBe(0);
  });

  it("marca a transação com a origem do binding (desfazer só as próprias ações)", () => {
    const { sync, ydoc } = setup();
    const origins: unknown[] = [];
    ydoc.on("afterTransaction", (transaction: Y.Transaction) => origins.push(transaction.origin));

    sync(el("a"));

    expect(origins).toEqual([ORIGIN]);
  });

  it("dois participantes convergem depois de inserir, mover e apagar", () => {
    const ana = setup();
    const bruno = setup();
    const exchange = () => {
      Y.applyUpdate(bruno.ydoc, Y.encodeStateAsUpdate(ana.ydoc));
      Y.applyUpdate(ana.ydoc, Y.encodeStateAsUpdate(bruno.ydoc));
    };
    ana.sync(el("r"), el("s"));
    exchange();

    ana.sync(el("r", 2), el("texto-r"), el("s"));
    bruno.sync(el("r"), el("s"), el("do-bruno"));
    exchange();
    const merged = readBoard(ana.board) as El[];
    ana.sync(...merged.filter((element) => element.id !== "r" && element.id !== "texto-r"));
    exchange();

    expect(ana.ids()).toEqual(["s", "do-bruno"]);
    expect(bruno.ids()).toEqual(ana.ids());
  });
});
