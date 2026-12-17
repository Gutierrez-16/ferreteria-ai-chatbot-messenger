import { Alert, Button, Card } from '@heroui/react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <Card className="border border-border p-6">
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Ocurrió un error en esta vista</Alert.Title>
              <Alert.Description className="space-y-3">
                <p>No se pudo renderizar esta sección. Intenta recargar nuevamente.</p>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => this.setState({ error: null })}
                >
                  Reintentar
                </Button>
              </Alert.Description>
            </Alert.Content>
          </Alert>
        </Card>
      );
    }

    return this.props.children;
  }
}
