import test from "node:test";
import assert from "node:assert/strict";
import {
	GmailService,
	canonicalReplySubject,
	encodeMimeHeader,
	normalizeSubjectForThreadComparison,
} from "../dist/gmail-service.js";

function decodeRaw(raw) {
	return Buffer.from(raw, "base64url").toString();
}

test("normalizeSubjectForThreadComparison ignores reply/forward prefixes, case, and whitespace", () => {
	assert.equal(
		normalizeSubjectForThreadComparison("Re: FW: LeRoy Jeffery Thomas; 26-01103 - ISSUES"),
		normalizeSubjectForThreadComparison("RE:   fw:   leroy jeffery thomas; 26-01103 - issues"),
	);
});

test("canonicalReplySubject preserves explicit non-empty requested subjects over source thread subjects", () => {
	assert.equal(canonicalReplySubject("Re: New system", "Fwd: New system"), "Re: New system");
	assert.equal(canonicalReplySubject("Re: New system", "New system"), "Re: New system");
	assert.equal(
		canonicalReplySubject(
			"Re: FW: LeRoy Jeffery Thomas, Jr & Taneshia Stacey-Ann Thomas; 26-01103 - ISSUES WITH JEEP WRANGLERS",
			"RE: FW: LeRoy Jeffery Thomas, Jr & Taneshia Stacey-Ann Thomas; 26-01103 - ISSUES WITH JEEP WRANGLERS",
		),
		"Re: FW: LeRoy Jeffery Thomas, Jr & Taneshia Stacey-Ann Thomas; 26-01103 - ISSUES WITH JEEP WRANGLERS",
	);
});

test("canonicalReplySubject falls back to source subject when requested subject is blank", () => {
	assert.equal(canonicalReplySubject("   ", "Fwd: New system"), "Fwd: New system");
	assert.equal(canonicalReplySubject("", undefined), "");
});

test("canonicalReplySubject does not rewrite materially different subjects", () => {
	assert.equal(
		canonicalReplySubject("New topic", "RE: FW: LeRoy Jeffery Thomas; 26-01103 - ISSUES"),
		"New topic",
	);
});

test("encodeMimeHeader leaves ascii alone and encodes unicode headers", () => {
	assert.equal(encodeMimeHeader("Plain subject"), "Plain subject");
	assert.equal(encodeMimeHeader("Inline composer demo — draft only"), "=?UTF-8?B?SW5saW5lIGNvbXBvc2VyIGRlbW8g4oCUIGRyYWZ0IG9ubHk=?=");
});

test("createDraft and sendMessage preserve explicit --subject when replying to a forwarded message", async () => {
	const created = [];
	const sent = [];
	const fakeGmail = {
		users: {
			messages: {
				get: async ({ id, format, metadataHeaders }) => {
					if (format === "minimal") return { data: { id, threadId: "thread-1" } };
					assert.deepEqual(metadataHeaders, ["Message-ID", "References", "Subject"]);
					return {
						data: {
							threadId: "thread-1",
							payload: {
								headers: [
									{ name: "Message-ID", value: "<source@example.com>" },
									{ name: "Subject", value: "Fwd: New system" },
								],
							},
						},
					};
				},
				send: async ({ requestBody }) => {
					sent.push(requestBody);
					return { data: { id: "sent-1", threadId: requestBody.threadId } };
				},
			},
			drafts: {
				create: async ({ requestBody }) => {
					created.push(requestBody.message);
					return { data: { id: "draft-1", message: requestBody.message } };
				},
			},
		},
	};

	const service = new GmailService();
	service.gmailClients.set("will@example.com", fakeGmail);

	await service.createDraft("will@example.com", ["to@example.com"], "Re: New system", "Body", {
		replyToMessageId: "message-1",
	});

	assert.equal(created.length, 1);
	assert.match(decodeRaw(created[0].raw), /^Subject: Re: New system\r?$/m);
	assert.equal(created[0].threadId, "thread-1");

	await service.sendMessage("will@example.com", ["to@example.com"], "Re: New system", "Body", {
		replyToMessageId: "message-1",
	});

	assert.equal(sent.length, 1);
	assert.match(decodeRaw(sent[0].raw), /^Subject: Re: New system\r?$/m);
	assert.equal(sent[0].threadId, "thread-1");
});
