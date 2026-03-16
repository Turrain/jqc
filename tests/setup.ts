import jquery from 'jquery';

// jsdom provides window globally — jQuery auto-detects it
(globalThis as any).$ = jquery;
(globalThis as any).jQuery = jquery;
