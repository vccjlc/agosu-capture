import { EditorView } from '@codemirror/view';
import { Notice, Plugin, PluginSettingTab, SecretComponent, Setting, editorInfoField, requestUrl } from 'obsidian';
import { findEnterLine } from './detect.ts';
import { inCodeOrFrontmatter } from './lines.ts';
import { prepare, submit, trigger } from './capture.ts';

export default class Capture extends Plugin {
	prefs = { secret: '', enabled: false };
	private pending = new Set<string>();

	async onload() {
		const data = await this.loadData();
		this.prefs.secret = typeof data?.secret === 'string' ? data.secret : '';
		this.prefs.enabled = data?.enabled === true;
		this.addSettingTab(new Settings(this));
		this.registerEditorExtension(EditorView.updateListener.of(update => {
			if (!update.docChanged) return;
			for (const tr of update.transactions) {
				const hit = findEnterLine(tr);
				if (!hit) continue;
				const body = trigger.exec(hit.text)?.[1];
				const file = tr.state.field(editorInfoField, false)?.file;
				if (!body || !file) continue;
				const lines = tr.state.doc.sliceString(0, tr.state.doc.line(hit.lineNumber).to).split('\n');
				if (inCodeOrFrontmatter(lines, hit.lineNumber - 1)) continue;
				void this.capture(body, update.view, file.path, hit.lineNumber, hit.text);
			}
		}));
	}

	private async capture(body: string, view: EditorView, path: string, number: number, original: string) {
		let plan: ReturnType<typeof prepare>;
		try {
			plan = prepare(body, Intl.DateTimeFormat().resolvedOptions().timeZone);
		} catch {
			new Notice('Couldn’t read this task. Check the title, date and time.');
			return;
		}
		if (!this.prefs.enabled) {
			new Notice('Preview · ' + plan.preview);
			return;
		}
		const token = /^[a-z0-9-]+$/.test(this.prefs.secret)
			? this.app.secretStorage.getSecret(this.prefs.secret)
			: null;
		if (!token) {
			new Notice('Choose a TickTick secret in Capture settings.');
			return;
		}
		const key = JSON.stringify([path, number, original]);
		if (this.pending.has(key)) return;
		this.pending.add(key);
		try {
			await submit(plan, async (endpoint, data) => {
				const res = await requestUrl({
					url: 'https://api.ticktick.com/open/v1' + endpoint,
					method: data ? 'POST' : 'GET',
					headers: { Authorization: 'Bearer ' + token },
					contentType: 'application/json',
					body: data ? JSON.stringify(data) : undefined,
				});
				return res.json;
			});
		} catch {
			new Notice('Couldn’t confirm the capture. Check the list name and TickTick before trying again.');
			return;
		} finally {
			this.pending.delete(key);
		}
		new Notice('Sent · ' + plan.preview);
		// Avoid overwriting edits made while waiting for the API.
		if (!view.dom.isConnected || view.state.field(editorInfoField, false)?.file?.path !== path) return;
		if (number > view.state.doc.lines) return;
		const line = view.state.doc.line(number);
		if (line.text === original) view.dispatch({ changes: { from: line.from, to: line.from + 2, insert: '↗ ' } });
	}
}

class Settings extends PluginSettingTab {
	private capture: Capture;

	constructor(plugin: Capture) {
		super(plugin.app, plugin);
		this.capture = plugin;
	}

	display() {
		const { containerEl, capture } = this;
		containerEl.empty();
		new Setting(containerEl)
			.setName('TickTick access token')
			.setDesc('Choose a secret stored in Obsidian.')
			.addComponent(el => new SecretComponent(this.app, el)
				.setValue(capture.prefs.secret)
				.onChange(value => {
					capture.prefs.secret = value ?? '';
					return capture.saveData(capture.prefs);
				}));
		new Setting(containerEl)
			.setName('Send to TickTick')
			.setDesc('Leave off for local previews. When enabled, pressing Enter sends the task.')
			.addToggle(toggle => toggle.setValue(capture.prefs.enabled).onChange(value => {
				capture.prefs.enabled = value;
				return capture.saveData(capture.prefs);
			}));
	}
}
