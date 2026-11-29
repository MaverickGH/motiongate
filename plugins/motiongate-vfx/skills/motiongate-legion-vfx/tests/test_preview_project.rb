# frozen_string_literal: true

require 'minitest/autorun'
require_relative '../scripts/preview_project'

class PreviewProjectTest < Minitest::Test
  def test_cue_correction_retains_original_keyframes
    state = {'timeline' => {}, 'captions' => [{'start' => 1, 'end' => 2,
      'words' => [{'start' => 1, 'end' => 1.4, 'text' => 'ЭТО —'}, {'start' => 1.4, 'end' => 2, 'text' => 'ВИДЕО'}]}]}
    edit = {'kind' => 'caption', 'index' => 0, 'words' => ['это —', 'кадр.'], 'bottom' => 1080, 'size' => 96}
    assert_equal [1, 2], MotionGate::Edit.new(state, edit, 4).apply
    cue = state.fetch('captions').first
    assert_equal 'ЭТО — КАДР.', cue.fetch('text')
    assert_equal [[1, 1.4], [1.4, 2]], cue.fetch('words').map { |word| word.values_at('start', 'end') }
    assert_equal [1080, 96], cue.values_at('bottom', 'size')
  end

  def test_split_retime_and_merge_preserve_word_timestamps
    words = [{'text' => 'ПЕРВЫЙ', 'start' => 1, 'end' => 1.4},
             {'text' => 'ВТОРОЙ', 'start' => 1.4, 'end' => 1.8},
             {'text' => 'ТРЕТИЙ', 'start' => 1.8, 'end' => 2.2}]
    state = {'timeline' => {}, 'captions' => [{'start' => 1, 'end' => 2.25, 'words' => words.dup}]}
    MotionGate::Edit.new(state, {'kind' => 'caption-split', 'index' => 0, 'after' => 2}, 3).apply
    assert_equal [[1, 1.8], [1.8, 2.25]], state['captions'].map { |c| c.values_at('start', 'end') }
    assert_equal 'ТРЕТИЙ', state['captions'][1]['text']
    MotionGate::Edit.new(state, {'kind' => 'caption-boundary', 'index' => 0, 'boundary' => 1.85}, 3).apply
    assert_equal 1.85, state['captions'][1]['start']
    assert_raises(MotionGate::InvalidEdit) do
      MotionGate::Edit.new(state, {'kind' => 'caption-boundary', 'index' => 0, 'boundary' => 2.05}, 3).apply
    end
    MotionGate::Edit.new(state, {'kind' => 'caption-merge', 'index' => 0}, 3).apply
    assert_equal words, state['captions'].first['words']
    assert_equal [1, 2.25], state['captions'].first.values_at('start', 'end')
  end

  def test_edit_reuses_untouched_window_and_retains_project
    example = File.expand_path('../../../examples/edit-comparison', __dir__)
    Dir.mktmpdir do |dir|
      options = {input: File.join(example, 'source.mp4'), mask: File.join(example, 'mask.mkv'),
                 timeline: File.join(example, 'clean.json'), captions: File.join(example, 'captions.json'),
                 project: File.join(dir, 'project.json'), python: ENV.fetch('MOTIONGATE_PYTHON', 'python3'),
                 fps: 30, width: 180}
      project = MotionGate::PreviewProject.new(options, dir)
      original = project.preview(0)
      tail = project.preview(1)
      assert_equal 120, original.fetch('count')
      assert_equal 15, tail.fetch('count')

      edit = {'kind' => 'source-crop', 'chunk' => 0, 'crop' => [0.1, 0.1, 0.9, 0.9]}
      invalid = edit.merge('crop' => [0.0, 0.1, 0.001, 0.9])
      assert_raises(MotionGate::InvalidEdit) { project.edit(0, invalid) }
      assert_equal 0, project.state_for_ui.fetch('revision')
      assert_equal 1, project.edit(0, edit).fetch('revision')
      changed = project.preview(0)
      assert_equal false, changed.fetch('cached')
      refute_equal original.fetch('key'), changed.fetch('key')
      same_tail = project.preview(1)
      assert_equal true, same_tail.fetch('cached')
      assert_equal tail.fetch('key'), same_tail.fetch('key')
      assert_raises(MotionGate::Conflict) { project.edit(0, edit) }
      assert_equal edit.fetch('crop'), MotionGate::PreviewProject.new(options, dir)
                                                              .sidecar('timeline').fetch('source_crops').first.fetch('crop')
      prior = project.preview(0, 'before')
      assert_equal original.fetch('key'), prior.fetch('key')
      assert_equal true, prior.fetch('cached')
      assert_equal false, same_tail.fetch('has_before')
      assert_equal 2, project.undo(1).fetch('revision')
      assert_equal original.fetch('key'), project.preview(0).fetch('key')
      assert_raises(MotionGate::Conflict) { project.undo(1) }
      assert_raises(MotionGate::InvalidEdit) { project.preview(0, 'before') }
    end
  end
end
