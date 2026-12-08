import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asksForProcedure, isConversationalFollowUp, isGreetingOrAcknowledgment } from '../src/features/chat/conversation/context';

test('contextual follow-ups are distinguished from a new incident', () => {
  assert.equal(isConversationalFollowUp('Okay, anything else to check?'), true);
  assert.equal(isConversationalFollowUp('Are you kidding me?'), true);
  assert.equal(isConversationalFollowUp('Are you sure?'), true);
  assert.equal(isConversationalFollowUp('Who is the PM of India?'), false);
  assert.equal(isConversationalFollowUp('How can I verify that?'), true);
  assert.equal(isConversationalFollowUp('Is there any flag for this in global settings?'), true);
  assert.equal(isConversationalFollowUp('Can I enable it globally?'), true);
  assert.equal(isConversationalFollowUp('Is there any flag for ISO uploads in global settings?'), false);
  assert.equal(isConversationalFollowUp('Can I enable this integration globally?'), false);
  assert.equal(isConversationalFollowUp('Database connections are timing out after a deployment.'), false);
  assert.equal(isConversationalFollowUp('Can you explain the GitHub integration?'), false);
});

test('greetings and acknowledgments can be answered without retrieving incidents', () => {
  assert.equal(isGreetingOrAcknowledgment('Hi!'), true);
  assert.equal(isGreetingOrAcknowledgment('Thanks.'), true);
  assert.equal(isGreetingOrAcknowledgment('Okay, anything else to check?'), false);
});

test('recognizes requests to expand a previous setup answer into a full procedure', () => {
  const question = 'Is there only one step for PowerDNS? Give me a complete guide, end to end';
  assert.equal(isConversationalFollowUp(question), true);
  assert.equal(asksForProcedure(question), true);
  assert.equal(isConversationalFollowUp('How to configure another provider?'), false);
});

test('recognizes short requirement questions, including informal grammar', () => {
  assert.equal(isConversationalFollowUp('is it requires zone?'), true);
  assert.equal(isConversationalFollowUp('Does it require a zone?'), true);
  assert.equal(isConversationalFollowUp('Do we also need a zone?'), true);
  assert.equal(isConversationalFollowUp('Does this provider require a zone?'), false);
  assert.equal(isConversationalFollowUp('Does PowerDNS require a zone?'), false);
});
