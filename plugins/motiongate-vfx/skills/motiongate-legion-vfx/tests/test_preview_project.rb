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
    end
  end
end
