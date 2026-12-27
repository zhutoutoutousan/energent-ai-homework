import { describe, expect, it } from 'vitest';
import {
  isQuestionAnswerEvent,
  parseQuestionAnswers,
  stripSystemInstructions,
  visibleUserText,
} from './userText';

const SYSTEM_BLOCK = '<system_instruction type="check_level">Be careful & concise.</system_instruction>';

describe('stripSystemInstructions', () => {
  it('removes one or more system instruction blocks and trims', () => {
    expect(stripSystemInstructions(`  ${SYSTEM_BLOCK}  Hello  `)).toBe('Hello');
    expect(
      stripSystemInstructions('A<system_instruction type="x">one</system_instruction>B<system_instruction>two</system_instruction>C'),
    ).toBe('ABC');
  });

  it('handles multiline blocks and case-insensitive tags', () => {
    const text = 'before\n<SYSTEM_INSTRUCTION type="a">\nline 1\nline 2\n</SYSTEM_INSTRUCTION>\nafter';
    expect(stripSystemInstructions(text)).toBe('before\n\nafter');
  });

  it('leaves text without instructions untouched apart from trimming', () => {
    expect(stripSystemInstructions('  plain text  ')).toBe('plain text');
    expect(stripSystemInstructions('')).toBe('');
  });

  it('returns an empty string when only instructions are present', () => {
    expect(stripSystemInstructions(SYSTEM_BLOCK)).toBe('');
  });
});

describe('parseQuestionAnswers', () => {
  const sampleText = [
    'Some visible text',
    '<question_answers tool_use_id="call_123">',
    '<qa index="0"><question>Which material?</question><answer>PLA</answer></qa>',
    '<qa index="1"><question>Colors?</question><answer>Red</answer><answer>Blue &amp; green</answer></qa>',
    '</question_answers>',
  ].join('\n');

  it('parses tool_use_id and indexed question/answer pairs', () => {
    const parsed = parseQuestionAnswers(sampleText);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toEqual({
      toolUseId: 'call_123',
      answers: [
        { question: 'Which material?', answers: ['PLA'] },
        { question: 'Colors?', answers: ['Red', 'Blue & green'] },
      ],
    });
  });

  it('parses multiple question_answers blocks', () => {
    const parsed = parseQuestionAnswers(
      '<question_answers tool_use_id="call_a"><qa><question>Q1</question><answer>A1</answer></qa></question_answers>' +
        '<question_answers tool_use_id="call_b"><qa><question>Q2</question><answer>A2</answer></qa></question_answers>',
    );
    expect(parsed).toEqual([
      { toolUseId: 'call_a', answers: [{ question: 'Q1', answers: ['A1'] }] },
      { toolUseId: 'call_b', answers: [{ question: 'Q2', answers: ['A2'] }] },
    ]);
  });

  it('decodes HTML entities once in answers and questions', () => {
    const parsed = parseQuestionAnswers(
      '<question_answers tool_use_id="call_1"><qa><question>a &lt; b &amp; c?</question><answer>&quot;quoted&quot; &#39;single&#039; &apos;apos&apos;</answer></qa></question_answers>',
    );
    expect(parsed[0]?.answers[0]?.question).toBe('a < b & c?');
    expect(parsed[0]?.answers[0]?.answers).toEqual([`"quoted" 'single' 'apos'`]);
  });

  it('does not double-decode escaped entities', () => {
    const parsed = parseQuestionAnswers(
      '<question_answers tool_use_id="call_1"><qa><question>Q</question><answer>&amp;lt;tag&amp;gt;</answer></qa></question_answers>',
    );
    expect(parsed[0]?.answers[0]?.answers).toEqual(['&lt;tag&gt;']);
  });

  it('skips qa blocks without a question and empty answers', () => {
    const parsed = parseQuestionAnswers(
      '<question_answers tool_use_id="call_1">' +
        '<qa><answer>orphan</answer></qa>' +
        '<qa><question>Empty?</question><answer>   </answer><answer></answer></qa>' +
        '<qa><question>Real?</question><answer>yes</answer></qa>' +
        '</question_answers>',
    );
    expect(parsed[0]).toEqual({
      toolUseId: 'call_1',
      answers: [
        { question: 'Empty?', answers: [] },
        { question: 'Real?', answers: ['yes'] },
      ],
    });
  });

  it('handles extra attributes and whitespace around tool_use_id', () => {
    const parsed = parseQuestionAnswers(
      '<question_answers id="qa" tool_use_id = "call_42" mode="single"><qa><question> Q </question><answer> A </answer></qa></question_answers>',
    );
    expect(parsed[0]).toEqual({ toolUseId: 'call_42', answers: [{ question: 'Q', answers: ['A'] }] });
  });

  it('returns an empty toolUseId when the attribute is missing or single-quoted', () => {
    expect(parseQuestionAnswers('<question_answers><qa><question>Q</question><answer>A</answer></qa></question_answers>')[0]?.toolUseId).toBe('');
    expect(parseQuestionAnswers("<question_answers tool_use_id='call_1'></question_answers>")[0]?.toolUseId).toBe('');
  });

  it('ignores inline <answer> tags that appear inside the question text', () => {
    const parsed = parseQuestionAnswers(
      '<question_answers tool_use_id="c"><qa><question>Use <answer>tag?</question><answer>yes</answer></qa></question_answers>',
    );
    // The question regex is case-insensitive and non-greedy; it captures "Use <answer>tag?"
    expect(parsed[0]?.answers[0]?.question).toBe('Use <answer>tag?');
  });

  it('returns an empty list when there are no blocks or the block is unclosed', () => {
    expect(parseQuestionAnswers('plain text')).toEqual([]);
    expect(parseQuestionAnswers('<question_answers tool_use_id="c"><qa><question>Q</question><answer>A</answer></qa>')).toEqual([]);
    expect(parseQuestionAnswers('')).toEqual([]);
  });

  it('matches blocks case-insensitively', () => {
    const parsed = parseQuestionAnswers(
      '<QUESTION_ANSWERS TOOL_USE_ID="c"><QA><QUESTION>Q</QUESTION><ANSWER>A</ANSWER></QA></QUESTION_ANSWERS>',
    );
    expect(parsed).toEqual([{ toolUseId: 'c', answers: [{ question: 'Q', answers: ['A'] }] }]);
  });
});

describe('visibleUserText', () => {
  it('strips both system instructions and question answer blocks', () => {
    const text = `${SYSTEM_BLOCK}\nPlease build a box.\n<question_answers tool_use_id="c"><qa><question>Q</question><answer>A</answer></qa></question_answers>`;
    expect(visibleUserText(text)).toBe('Please build a box.');
  });

  it('returns an empty string when only embedded blocks remain', () => {
    expect(visibleUserText('<question_answers tool_use_id="c"><qa><question>Q</question><answer>A</answer></qa></question_answers>')).toBe('');
    expect(visibleUserText(SYSTEM_BLOCK)).toBe('');
  });

  it('preserves plain user text untouched apart from trimming', () => {
    expect(visibleUserText('  Make a 20mm cube  ')).toBe('Make a 20mm cube');
  });
});

describe('isQuestionAnswerEvent', () => {
  it('detects question_answers tags case-insensitively', () => {
    expect(isQuestionAnswerEvent('<question_answers tool_use_id="c"></question_answers>')).toBe(true);
    expect(isQuestionAnswerEvent('prefix <QUESTION_ANSWERS>')).toBe(true);
    expect(isQuestionAnswerEvent('<question_answers>')).toBe(true);
  });

  it('returns false for unrelated text and lookalike tags', () => {
    expect(isQuestionAnswerEvent('hello world')).toBe(false);
    expect(isQuestionAnswerEvent('<question>Q</question>')).toBe(false);
    expect(isQuestionAnswerEvent('<question_answers_v2>')).toBe(false);
    expect(isQuestionAnswerEvent('')).toBe(false);
  });
});
