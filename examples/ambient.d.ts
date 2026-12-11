declare module '@nestjs/common' {
  export function Module(metadata: Record<string, unknown>): ClassDecorator;
  export function Injectable(): ClassDecorator;
  export function Controller(prefix?: string): ClassDecorator;
  export function Post(path?: string): MethodDecorator;
  export function Get(path?: string): MethodDecorator;
  export function Body(): ParameterDecorator;
  export function Param(property?: string): ParameterDecorator;
  export function Query(property?: string): ParameterDecorator;
}

declare module '@nestjs/config' {
  export class ConfigService {
    get<T = string>(propertyPath: string): T | undefined;
  }
}

declare module 'next/server' {
  export interface NextRequest {
    json(): Promise<Record<string, unknown>>;
  }

  export const NextResponse: {
    json(body: unknown, init?: { status?: number }): unknown;
  };
}
