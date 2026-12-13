import { spawn } from 'node:child_process';
import type { Factory } from '../factory.js';
import type { CliOperationJsonBody } from '../openapi.js';
import type { components } from '../generated/openapi-types.js';
import { CliError } from '../runtime/errors.js';
import { requestOperation } from './shared/operation.js';

type Browser = components['schemas']['Browser'];
type View = components['schemas']['View'];

export async function openExternalUrl(value: string): Promise<void> {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol)) throw new CliError('Expected an HTTP View link');
  const program = process.platform === 'win32' ? 'rundll32.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  // url.href keeps the fragment, which carries the View token.
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', url.href] : [url.href];
  await new Promise<void>((resolve, reject) => {
    const child = spawn(program, args, { stdio: 'ignore', windowsHide: true });
    child.on('error', reject);
    child.on('exit', (code) => code === 0 ? resolve() : reject(new CliError(`Could not open the View link (exit ${code})`)));
  });
}

function isBrowser(value: unknown): value is Browser {
  return typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'string';
}

/**
 * `browsers create --open`: a read-only View of the Session this create
 * acquired, opened in the person's browser. The create response ties the
 * Session to this request only through `sessionAction` (started or joined);
 * without it there is no proof which Session is this create's, so no link is
 * issued. It never polls by Browser ID (that can attach to a replacement
 * start), and never starts, stops or switches machines. Control stays with the
 * explicit View workflow (`views create` with `takeover`).
 */
export async function openBrowserLiveView(factory: Factory, created: unknown): Promise<void> {
  if (!isBrowser(created)) throw new CliError('The create response has no Browser ID; no View link was issued');
  const { id, sessionId, sessionAction } = created;
  if (!sessionId || !sessionAction) {
    throw new CliError(`Browser ${id} was created, but the response names no Session it acquired`
      + ` (status ${created.status}); no View link was issued. Its Session is not guessed from the Browser.`);
  }
  let view: View;
  try {
    view = await requestOperation(factory, 'views.create', {
      body: { sessionId } satisfies CliOperationJsonBody<'views.create'>,
    }) as View;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CliError(`Browser ${id} (Session ${sessionId}, ${sessionAction}): the View link was not issued: ${reason}`);
  }
  if (!view.url) throw new CliError(`Browser ${id} (Session ${sessionId}): the View response carried no link`);
  factory.io.writeErr(`Opening a read-only View of Session ${sessionId} (${sessionAction}) of Browser ${id}\n`);
  await (factory.openUrl ?? openExternalUrl)(view.url);
}
