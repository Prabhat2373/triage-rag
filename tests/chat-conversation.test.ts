import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isConversationalFollowUp, isGreetingOrAcknowledgment } from '../src/features/chat/conversation/context';

test('contextual follow-ups are distinguished from a new incident', () => {
  assert.equal(isConversationalFollowUp('Okay, anything else to check?'), true);
  assert.equal(isConversationalFollowUp('How can I verify that?'), true);
  assert.equal(isConversationalFollowUp('Database connections are timing out after a deployment.'), false);
  assert.equal(isConversationalFollowUp('Can you explain the GitHub integration?'), false);
});

test('greetings and acknowledgments can be answered without retrieving incidents', () => {
  assert.equal(isGreetingOrAcknowledgment('Hi!'), true);
  assert.equal(isGreetingOrAcknowledgment('Thanks.'), true);
  assert.equal(isGreetingOrAcknowledgment('Okay, anything else to check?'), false);
});
