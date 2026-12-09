import {
	NodeConnectionTypes,
	type IDataObject,
	type IHookFunctions,
	type ILoadOptionsFunctions,
	type INodePropertyOptions,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';
import { formgongRequest, segment } from '../Formgong/GenericFunctions';
import { validSignature } from './signature';

type HookData = { webhookId?: string; signingKey?: string; formId?: string };

export class FormgongTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Formgong Trigger',
		name: 'formgongTrigger',
		icon: { light: 'file:../../icons/formgong.svg', dark: 'file:../../icons/formgong.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: 'New submission',
		description: 'Starts the workflow when a Formgong form receives a submission',
		defaults: { name: 'Formgong Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'formgongApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Form Name or ID',
				name: 'formId',
				type: 'options',
				required: true,
				default: '',
				typeOptions: { loadOptionsMethod: 'getForms' },
				description:
					'The form to watch. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Include Test Events',
						name: 'includeTestEvents',
						type: 'boolean',
						default: true,
						description:
							'Whether to start the workflow for the "Send test" button in Formgong (event webhook.test)',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getForms(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const result = await formgongRequest.call(this, 'GET', '/forms');
				const forms = (result.forms as IDataObject[] | undefined) ?? [];
				return forms.map((form) => ({ name: String(form.name), value: String(form.id) }));
			},
		},
	};

	// Formgong registers the webhook on activation and removes it on deactivation.
	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node') as HookData;
				const formId = this.getNodeParameter('formId') as string;
				if (!data.webhookId || data.formId !== formId) return false;
				const result = await formgongRequest.call(this, 'GET', `/forms/${segment(formId)}/webhooks`);
				const url = this.getNodeWebhookUrl('default');
				const webhooks = (result.webhooks as IDataObject[] | undefined) ?? [];
				return webhooks.some((webhook) => webhook.id === data.webhookId && webhook.url === url);
			},
			async create(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node') as HookData;
				const formId = this.getNodeParameter('formId') as string;
				const result = await formgongRequest.call(this, 'POST', `/forms/${segment(formId)}/webhooks`, {
					url: this.getNodeWebhookUrl('default') as string,
				});
				data.webhookId = String((result.webhook as IDataObject).id);
				data.signingKey = String(result.signing_secret);
				data.formId = formId;
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node') as HookData;
				if (data.webhookId && data.formId) {
					try {
						await formgongRequest.call(this, 'DELETE', `/forms/${segment(data.formId)}/webhooks/${segment(data.webhookId)}`);
					} catch (error) {
						this.logger.warn('Formgong: could not remove the webhook', { error: (error as Error).message });
						return false;
					}
				}
				delete data.webhookId;
				delete data.signingKey;
				delete data.formId;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const data = this.getWorkflowStaticData('node') as HookData;
		const raw = (req as unknown as { rawBody?: Buffer }).rawBody;
		if (!data.signingKey || !raw || !validSignature(raw, req.header('x-signature'), data.signingKey)) {
			this.getResponseObject().status(401).send('Invalid Formgong signature');
			return { noWebhookResponse: true };
		}
		const body = (req.body ?? {}) as IDataObject;
		const options = this.getNodeParameter('options', {}) as { includeTestEvents?: boolean };
		const includeTest = options.includeTestEvents ?? true;
		if (!includeTest && body.event === 'webhook.test') return { webhookResponse: 'ignored test event' };
		return { workflowData: [this.helpers.returnJsonArray(body)] };
	}
}
