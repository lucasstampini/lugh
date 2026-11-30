"use client";

import { Component, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

type Props = { children: ReactNode };
type State = { failed: boolean };

// Um erro dentro do quadro para aqui. Sem esta barreira ele subiria até o app/error.tsx,
// a sala inteira desmontaria e a chamada de vídeo cairia junto.
export class BoardErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("Erro no quadro", error);
  }

  // Remonta o quadro: o desenho volta do documento da sessão (Yjs).
  private reload = () => this.setState({ failed: false });

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <div role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="font-heading text-xl font-extrabold">O quadro travou</p>
        <Button onClick={this.reload}>Recarregar quadro</Button>
      </div>
    );
  }
}
