import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

/**
 * Calls the Formgong REST API (https://formgong.com/en/docs/api/). `path` is relative to /api/v1.
 * Errors come back as { error: { code, message } } and become n8n API errors.
 */
export async function formgongRequest(
	this: IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
): Promise<IDataObject> {
	const credentials = await this.getCredentials('formgongApi');
	const baseUrl = String(credentials.baseUrl || 'https://formgong.com').replace(/\/+$/, '');
	const options: IHttpRequestOptions = {
		method,
		url: `${baseUrl}/api/v1${path}`,
		headers: { Accept: 'application/json' },
		json: true,
	};
	if (body) options.body = body;
	if (qs) options.qs = qs;
	try {
		return (await this.helpers.httpRequestWithAuthentication.call(this, 'formgongApi', options)) as IDataObject;
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject);
	}
}

/** Path segment for an id typed by the user or taken from an expression. */
export function segment(id: string): string {
	return encodeURIComponent(id.trim());
}
