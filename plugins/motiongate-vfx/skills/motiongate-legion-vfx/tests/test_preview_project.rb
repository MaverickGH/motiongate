# frozen_string_literal: true

require 'minitest/autorun'
require_relative '../scripts/preview_project'

class PreviewProjectTest < Minitest::Test
  def test_graphics_font_inheritance_and_caption_isolation
    effect = {'type' => 'panel', 'start' => 1.0, 'end' => 2.0}
    timeline = {'effects' => [effect], 'caption_look' => {'font_role' => 'inter-black'}}
    edit = lambda do |font, scope = {}|
      MotionGate::Edit.new({'timeline' => timeline}, {'kind' => 'graphics-font', 'font' => font}.merge(scope), 4).apply
    end
    assert_equal [0, 4], edit.call('geist-bold')
    assert_equal [1.0, 2.0], edit.call('pt-serif-bold', 'index' => 0)
    assert_equal 'pt-serif-bold', effect.fetch('text_font')
    assert_raises(MotionGate::InvalidEdit) { edit.call('anton', 'index' => 0) }
    assert_raises(MotionGate::InvalidEdit) { edit.call('inter-bold', 'index' => -1) }
    edit.call(nil, 'index' => 0)
    refute effect.key?('text_font')
    assert_equal 'geist-bold', timeline.fetch('text_font')
    edit.call(nil)
    refute timeline.key?('text_font')
    assert_equal 'inter-black', timeline.dig('caption_look', 'font_role')
  end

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

  def test_phone_reorder_keeps_explicit_and_default_entrance_slots
    phones = {'type' => 'browser', 'variant' => 'phone-showcase', 'start' => 2, 'end' => 6,
      'screens' => [{'image' => 'a.webp', 'label' => 'A', 'at' => 2.1, 'icon' => 'map'},
                    {'image' => 'b.webp', 'label' => 'B', 'crop' => [0, 5, 400, 820]}]}
    state = {'timeline' => {'effects' => [phones]}}
    screens = [{'screen' => 1, 'label' => 'Сначала B'}, {'screen' => 0, 'label' => 'Затем A'}]
    edit = {'kind' => 'showcase-phones', 'index' => 0, 'title' => 'Демо', 'screens' => screens}

    assert_equal [2, 6], MotionGate::Edit.new(state, edit, 9).apply
    assert_equal %w[b.webp a.webp], phones['screens'].map { |screen| screen.fetch('image') }
    assert_equal [2.1, nil], phones['screens'].map { |screen| screen['at'] }
    assert_equal [0, 5, 400, 820], phones['screens'][0]['crop']
    assert_equal 'map', phones['screens'][1]['icon']
    assert_raises(MotionGate::InvalidEdit) do
      MotionGate::Edit.new(state, edit.merge('screens' => [screens.first, screens.first]), 9).apply
    end
  end

  def test_address_interval_includes_old_start_and_short_hold_is_rejected
    effect = {'type' => 'cta', 'variant' => 'address-hold', 'start' => 3.9, 'end' => 9, 'url' => 'old.example'}
    state = {'timeline' => {'effects' => [effect]}}
    edit = {'kind' => 'showcase-address', 'index' => 0, 'start' => 4.1,
            'url' => 'new.example', 'subtitle' => 'ДЕМО'}

    assert_equal [3.9, 9], MotionGate::Edit.new(state, edit, 9).apply
    assert_equal 'new.example', effect['url']
    assert_raises(MotionGate::InvalidEdit) do
      MotionGate::Edit.new(state, edit.merge('start' => 7), 9).apply
    end
    assert_equal 4.1, effect['start']
  end

  def test_graphic_upload_stays_local_and_generation_keeps_prompt
    python = ENV.fetch('MOTIONGATE_PYTHON', 'python3')
    source = File.expand_path('../examples/showcase/map.webp', __dir__)
    encoded = Base64.strict_encode64(File.binread(source))
    local = MotionGate::PreviewAssets.new(python, key: nil)
    assert_raises(MotionGate::InvalidEdit) { local.generate('prompt' => 'Устройство') }
    bytes, origin, provenance = local.upload('image' => encoded, 'filename' => 'map.webp')
    assert_equal 'capture', origin
    assert_equal 'Локальный файл — map.webp', provenance
    Dir.mktmpdir do |root|
      relative, file = local.store(root, bytes)
      assert_equal File.realpath(File.join(root, relative)), file
      assert_equal 'WEBP', File.binread(file).byteslice(8, 4)
      assert_raises(MotionGate::InvalidEdit) { local.store(root, 'not an image') }
    end

    provider = MotionGate::PreviewAssets.new(python, key: 'test-key')
    provider.stub(:request_image, ->(payload) {
      assert_equal 'transparent', payload[:background]
      assert_match(/Устройство/, payload[:prompt])
      encoded
    }) do
      _, origin, provenance = provider.generate('prompt' => 'Устройство')
      assert_equal 'generated', origin
      assert_match(/Устройство/, provenance)
    end
  end

  def test_timeline_move_and_duplicate_keep_relative_clocks
    effect = {'type' => 'diagram', 'variant' => 'signal-flow', 'start' => 1, 'end' => 4,
              'nodes' => [{'at' => 1.4, 'label' => 'A'}],
              'edges' => [{'at' => 2, 'seconds' => 0.45}]}
    state = {'timeline' => {'effects' => [effect]}}
    edit = {'kind' => 'effect-timing', 'index' => 0, 'start' => 2, 'end' => 5, 'z_index' => 3}
    assert_equal [1, 5], MotionGate::Edit.new(state, edit, 9).apply
    items = state['timeline']['effects']
    assert_equal 2.4, items[0]['nodes'][0]['at']
    assert_equal({'at' => 3.0, 'seconds' => 0.45}, items[0]['edges'][0])
    assert_equal 3, items[0]['z_index']
    copy = {'kind' => 'effect-duplicate', 'index' => 0, 'start' => 5, 'end' => 8}
    assert_equal [5, 8], MotionGate::Edit.new(state, copy, 9).apply
    assert_equal 6.0, items.last['edges'][0]['at']
    assert_equal 3.0, items.first['edges'][0]['at']
  end

  def test_library_placement_and_keyframes_follow_effect_timing
    state = {'timeline' => {'effects' => []}}
    add = {'kind' => 'effect-add', 'preset' => 'panel', 'start' => 1, 'end' => 4,
           'position' => [640, 1200]}
    assert_equal [1, 4], MotionGate::Edit.new(state, add, 9).apply
    items = state['timeline']['effects']
    assert_equal [640,1200,1], items.first['transform_keys'].first.values_at('x','y','opacity')
    key = {'kind' => 'keyframe-save', 'index' => 0, 'at' => 2, 'x' => 700,
           'y' => 1290, 'scale' => 0.8, 'angle' => 30, 'opacity' => 0.5}
    MotionGate::Edit.new(state, key, 9).apply
    move = {'kind' => 'effect-timing', 'index' => 0, 'start' => 2, 'end' => 5}
    MotionGate::Edit.new(state, move, 9).apply
    assert_equal [2,3], items.first['transform_keys'].map { |entry| entry['at'] }
    MotionGate::Edit.new(state, key.merge('kind' => 'keyframe-delete', 'at' => 3), 9).apply
    assert_equal [2], items.first['transform_keys'].map { |entry| entry['at'] }
  end

  def test_key_move_and_copy_keep_pose_and_outgoing_easing
    keys = [
      {'at' => 1, 'x' => 540, 'y' => 824, 'scale' => 0.75, 'angle' => -8, 'opacity' => 0.4,
       'ease' => 'ease-out', 'ease_strength' => 0.8},
      {'at' => 2, 'x' => 540, 'y' => 824, 'scale' => 1, 'angle' => 0, 'opacity' => 1}
    ]
    effect = {'type' => 'browser', 'variant' => 'phone-showcase', 'start' => 1, 'end' => 5, 'transform_keys' => keys}
    copy = {'kind' => 'keyframe-copy', 'index' => 0, 'at' => 1, 'to' => 3}
    assert_equal [1, 5], MotionGate::TimelineEdit.new([effect], copy, 8).apply
    assert_equal keys.first.merge('at' => 3), effect['transform_keys'].last
    move = copy.merge('kind' => 'keyframe-move', 'at' => 3, 'to' => 4)
    MotionGate::TimelineEdit.new([effect], move, 8).apply
    assert_equal [1, 2, 4], effect['transform_keys'].map { |key| key['at'] }
    assert_raises(MotionGate::InvalidEdit) { MotionGate::TimelineEdit.new([effect], move.merge('at' => 4, 'to' => 2), 8).apply }
    assert_raises(MotionGate::InvalidEdit) { MotionGate::TimelineEdit.new([effect], copy.merge('to' => 4.9999999), 8).apply }
    assert_equal [1, 2, 4], effect['transform_keys'].map { |key| key['at'] }
    update = effect['transform_keys'].last.merge('kind' => 'keyframe-save', 'index' => 0, 'ease' => 'linear')
    MotionGate::TimelineEdit.new([effect], update, 8).apply
    refute effect['transform_keys'].last.key?('ease')
  end

  def test_reference_rhythm_respects_caps_and_existing_joins
    cue = {'start' => 2.95, 'end' => 3.2, 'text' => 'ЭТА РЕПЛИКА',
           'words' => [{'start' => 2.95, 'end' => 2.95, 'text' => 'ЭТА'},
                       {'start' => 2.95, 'end' => 3.2, 'text' => 'РЕПЛИКА'}]}
    state = {'captions' => [cue], 'timeline' => {}}
    sequence = MotionGate::PreviewSequence.new(source: 'video.mp4', mask: 'mask.mkv',
                                                frames: 240, fps: 30, cache: Dir.tmpdir,
                                                project_file: 'demo.json')
    edit = {'kind' => 'reference-rhythm', 'reference_duration' => 8, 'cuts' => [3,6], 'zoom' => 1.12}
    plan = sequence.reference_plan(state, edit)
    assert_equal [88, 180], plan['frames']
    assert_equal %w[adjusted cut], plan['rows'].map { |row| row['status'] }
    assert_equal [0, 8], sequence.edit(state, edit)
    assert_equal [cue], state['captions']
    assert_equal [[0, 88, nil], [88, 180, 1.12], [180, 240, nil]],
                 sequence.view(state)['clips'].map { |clip| clip.values_at('in', 'out', 'zoom') }
    assert_empty sequence.reference_plan(state, edit)['frames']
  end

  def test_legion_brand_validates_before_replacing_project_settings
    state = {'timeline' => {'effects' => []}}
    brand = {'background' => 'station', 'logo' => 'site'}
    edit = {'kind' => 'legion-brand', 'legion_brand' => brand}
    assert_equal [0, 9], MotionGate::Edit.new(state, edit, 9).apply
    assert_equal brand, state['timeline']['legion_brand']
    invalid = brand.merge('background' => '../photo.png')
    assert_raises(MotionGate::InvalidEdit) do
      MotionGate::Edit.new(state, edit.merge('legion_brand' => invalid), 9).apply
    end
    assert_equal brand, state['timeline']['legion_brand']
  end

  def test_clip_brand_follows_clip_ids_and_recomputes_fades
    state = {'captions' => [], 'timeline' => {'effects' => [], 'legion_brand' => {'background'=>'paper', 'logo'=>'site'}}}
    seq = MotionGate::PreviewSequence.new(source:'video.mp4', mask:'mask.mkv', frames:150, fps:30, cache:'.', project_file:'sample.json')
    set = ->(id, brand) { seq.edit_brand(state, {'clip'=>id, 'brand'=>brand}) }
    split = ->(id, at) { seq.edit(state, {'kind'=>'clip-split', 'id'=>id, 'at_frame'=>at}) }
    set.call('source', {'logo'=>'none'})
    split.call('source', 60)
    b = seq.view(state)['clips'].last.fetch('id')
    set.call(b, {'background'=>'station', 'fade'=>1})
    split.call(b, 70)
    c = seq.view(state)['clips'].last.fetch('id')
    rows = seq.brand_ranges(state)
    assert_equal %w[none site site], rows.map { |r| r['logo'] }
    assert_equal ['paper','station','station'], rows.map { |r| r['background'] }
    assert_nil rows[0]['transition']
    assert_equal({'from'=>'paper', 'start'=>2.0, 'end'=>89.fdiv(30)}, rows[1]['transition'])
    assert_equal rows[1]['transition'], rows[2]['transition']
    state['timeline']['legion_brand']['background'] = 'warm'
    assert_equal 'warm', seq.brand_ranges(state)[1]['transition']['from']
    seq.edit(state, {'kind'=>'clip-move', 'id'=>c, 'index'=>0})
    rows = seq.brand_ranges(state)
    assert_nil rows[0]['transition']
    assert_equal 'warm', rows[2]['transition']['from']
    assert_in_delta rows[2]['end'] - 1.fdiv(30), rows[2]['transition']['end'], 1e-8
    set.call(b, {'fade'=>0})
    assert_nil seq.view(state)['clips'].last['brand']
    assert_nil seq.brand_ranges(state).last['transition']
    assert_raises(MotionGate::InvalidEdit) { set.call('bad-id', {}) }
    assert_raises(MotionGate::InvalidEdit) { set.call(c, {'background'=>'../file'}) }
    assert_raises(MotionGate::InvalidEdit) { set.call(c, {'fade'=>3.5}) }
    seq.edit(state, {'kind'=>'clip-delete', 'id'=>c})
    refute state.fetch('clip_brands').key?(c)
  end

  def test_legion_preset_holds_opening_and_anchors_its_editable_accents
    Dir.mktmpdir do |dir|
      state = {'captions' => [], 'timeline' => {'effects' => []}}
      sequence = MotionGate::PreviewSequence.new(source: 'video.mp4', mask: 'mask.mkv',
                                                  frames: 360, fps: 30, cache: dir,
                                                  project_file: File.join(dir, 'legion.json'))
      edit = {'kind' => 'reference-rhythm', 'preset' => 'legion', 'reference_duration' => 12,
              'cuts' => [0.4, 1.9, 2.45, 2.7, 4, 5.3, 6.7, 9.4], 'beats' => [5.32],
              'events' => [{'kind' => 'dip-light', 'start' => 0.6, 'end' => 0.9},
                           {'kind' => 'dip-dark', 'start' => 3.1, 'end' => 3.3}]}
      plan = sequence.reference_plan(state, edit)
      assert_equal %w[opening opening], plan['rows'].first(2).map { |row| row['reason'] }
      assert_operator plan['frames'].first, :>=, 72
      assert plan['frames'].take_while { |f| f < 240 }.each_cons(2).all? { |a,b| b-a >= 35 }
      assert_empty plan['effects']
      assert_equal 'impact', plan['accents'].find { |a| a['frame'] == 159 }['sound']
      assert plan['caption_change']
      assert_equal [0,12], sequence.edit(state, edit)
      assert_equal ['#e5322d', 94], state['timeline']['caption_look'].values_at('accent', 'size')
      assert_equal 'wipe', state['timeline']['effects'].first['variant']
      clips = state['sequence']['clips']
      sounds = state['sequence']['tracks']['sfx']['items']
      assert_equal plan['frames'].length, sounds.length
      sounds.each_with_index do |item,i|
        assert_equal clips[i+1]['id'], item['clip']
        assert_equal plan['frames'][i].fdiv(30), item['at']
        assert_equal 'RIFF', File.binread(sequence.package_files(state).fetch(item['file']), 4)
      end
      followup = sequence.reference_plan(state, edit)
      refute followup['caption_change']
      assert_empty followup['frames']
      assert_empty followup['accents']

      quiet = edit.merge('cuts' => [], 'events' => [], 'opening_hold' => 3.1, 'sound' => false,
                         'transitions' => false)
      fresh = {'captions' => [], 'timeline' => {'effects' => []}}
      assert_equal [0,12], sequence.edit(fresh, quiet)
      assert_equal 94, fresh['timeline']['caption_look']['size']
      refute fresh.key?('sequence')
    end
  end

  def test_legion_visual_cut_keeps_a_continuous_caps_cue_editable
    cue = {'start'=>2, 'end'=>4.2, 'text'=>'ЕДИНАЯ РЕПЛИКА', 'words'=>[
      {'start'=>2, 'end'=>3, 'text'=>'ЕДИНАЯ'}, {'start'=>3, 'end'=>4.2, 'text'=>'РЕПЛИКА'}]}
    state = {'captions'=>[cue], 'timeline'=>{'effects'=>[]}}
    sequence = MotionGate::PreviewSequence.new(source:'video.mp4', mask:'mask.mkv', frames:240, fps:30,
                                              cache:Dir.tmpdir, project_file:'demo.json')
    edit = {'kind'=>'reference-rhythm', 'preset'=>'legion', 'reference_duration'=>8,
            'cuts'=>[2.5], 'sound'=>false, 'transitions'=>false}
    assert_equal [75], sequence.reference_plan(state, edit)['frames']
    sequence.edit(state, edit)
    assert_equal [cue], state['captions']
    interval = MotionGate::Edit.new(state, {'kind'=>'caption', 'index'=>0, 'words'=>%w[ЭТА РЕПЛИКА],
                                           'bottom'=>1620,'size'=>94}, 8).apply
    sequence.keep_caption_edits(state, interval)
    edited = state['captions'].first
    sequence.edit(state, {'kind'=>'clip-framing', 'id'=>state['sequence']['clips'][1]['id'], 'zoom'=>1.2})
    assert_equal [edited], state['captions']
    assert_equal [[0,75],[75,240]], sequence.view(state)['clips'].map { |clip| clip.values_at('in','out') }
  end

  def test_reference_effects_can_apply_without_splitting_and_do_not_duplicate
    state = {'captions' => [], 'timeline' => {'effects' => []}}
    sequence = MotionGate::PreviewSequence.new(source: 'video.mp4', mask: 'mask.mkv',
                                                frames: 600, fps: 30, cache: Dir.tmpdir, project_file: 'demo.json')
    edit = {'kind' => 'reference-rhythm', 'reference_duration' => 10, 'cuts' => [], 'events' => [
      {'kind' => 'zoom', 'start' => 1, 'ramp_end' => 2, 'end' => 3, 'scale' => 1.23},
      {'kind' => 'dip-dark', 'start' => 4, 'end' => 5},
      {'kind' => 'phone', 'start' => 6, 'end' => 9, 'box' => [0.5, 0.2, 0.8, 0.6]}
    ]}
    assert_equal [0, 20], sequence.edit(state, edit)
    refute state.key?('sequence')
    zoom, dip, panel = state['timeline']['effects']
    assert_equal [[2,1],[4,1.23]], zoom['transform_keys'].map { |key| key.values_at('at','scale') }
    assert_equal ['transition','dip-dark',8,10], dip.values_at('type','variant','start','end')
    assert_equal ['panel','editorial'], panel.values_at('type','variant')
    assert_empty sequence.reference_plan(state, edit)['effects']
    assert_raises(MotionGate::InvalidEdit) { sequence.edit(state, edit) }
  end

  def test_clip_trim_split_and_move_keep_source_caption_times
    example = File.expand_path('../../../examples/edit-comparison', __dir__)
    Dir.mktmpdir do |dir|
      cue = [{'text' => 'ПЕРВОЕ ВТОРОЕ', 'start' => 0.1, 'end' => 1.5,
              'words' => [{'text' => 'ПЕРВОЕ', 'start' => 0.1, 'end' => 0.4},
                          {'text' => 'ВТОРОЕ', 'start' => 1.1, 'end' => 1.5}]}]
      caption_path = File.join(dir, 'caps.json')
      File.write(caption_path, JSON.generate(cue))
      options = {input: File.join(example, 'source.mp4'), mask: File.join(example, 'mask.mkv'),
                 captions: caption_path, project: File.join(dir, 'project.json'),
                 python: ENV.fetch('MOTIONGATE_PYTHON', 'python3'), fps: 30, width: 180}
      project = MotionGate::PreviewProject.new(options, dir)
      assert_raises(MotionGate::InvalidEdit) do
        project.edit(0, {'kind' => 'clip-split', 'id' => 'source', 'at_frame' => 30.5})
      end
      project.edit(0, {'kind' => 'clip-split', 'id' => 'source', 'at_frame' => 30})
      copy = project.state_for_ui.dig('media','clips',1,'id')
      project.edit(1, {'kind' => 'clip-trim', 'id' => copy, 'in' => 1, 'out' => 2})
      project.edit(2, {'kind' => 'clip-move', 'id' => copy, 'index' => 0})
      current = project.state_for_ui
      assert_equal [copy, 'source'], current.dig('media','clips').map { |clip| clip.fetch('id') }
      assert_equal 2.0, current['duration']
      assert_equal [['ВТОРОЕ', 0.1, 0.5], ['ПЕРВОЕ', 1.1, 1.4]],
                   current['captions'].flat_map { |caption| caption.fetch('words') }
                          .map { |word| word.values_at('text','start','end') }
      assert_equal 60, project.preview(0)['count']
      project.edit(3, {'kind' => 'caption', 'index' => 0, 'words' => ['ИЗМЕНЕНО']})
      project.edit(4, {'kind' => 'clip-move', 'id' => copy, 'index' => 1})
      assert_equal ['ПЕРВОЕ', 'ИЗМЕНЕНО'], project.state_for_ui['captions'].map { |caption| caption.fetch('text') }
      project.close
    end
  end

  def test_autosave_recovers_latest_completed_checkpoint
    Dir.mktmpdir do |dir|
      path = File.join(dir, 'project.json')
      store = MotionGate::ProjectStore.new(path)
      state = {'version' => 1, 'revision' => 0,
               'inputs' => {'source' => File.join(dir, 'source.mp4'), 'fps' => 30},
               'timeline' => {'effects' => [], 'asset_root' => File.join(dir, 'assets')}, 'captions' => []}
      store.save(state, expected: nil)
      assert_equal 'source.mp4', JSON.parse(File.read(path)).dig('inputs','source')
      assert_equal 'assets', JSON.parse(File.read(path)).dig('timeline','asset_root')
      store.save(state.merge('revision' => 1), expected: 0)
      assert_raises(MotionGate::Conflict) { store.save(state.merge('revision' => 2), expected: 0) }
      assert_equal [1,0], store.checkpoints.map { |entry| entry['revision'] }

      File.write(path, '{"incomplete":')
      recovered, fallback = store.load
      assert_equal 1, recovered['revision']
      assert fallback
      assert_equal 0, store.checkpoint(0)['revision']
      store.save(store.runtime_state(recovered).merge('revision' => store.next_revision(1)), expected: 1)
      primary, fallback = store.load
      assert_equal 2, primary['revision']
      refute fallback
    end
  end

  def test_archive_rewrites_referenced_assets_deduplicates_and_reports_missing_files
    Dir.mktmpdir do |dir|
      source = File.join(dir, 'clip.mp4')
      picture = File.join(dir, 'actual.png')
      File.write(source, 'clip')
      File.write(picture, 'image')
      effect = {'type' => 'browser', 'image' => picture, 'shots' => [{'image' => 'actual.png'}]}
      state = {'inputs' => {'source' => source, 'fps' => 30},
               'timeline' => {'asset_root' => dir, 'effects' => [effect]}, 'captions' => []}
      sequence = Object.new
      def sequence.package_files(_state)
        {}
      end
      plan = MotionGate::ProjectArchive.new(state, sequence).plan
      bundled = plan.dig('project','timeline','effects',0)
      assert_equal 'inputs/source.mp4', plan.dig('project','inputs','source')
      assert_equal bundled.fetch('image'), bundled.fetch('shots').first.fetch('image')
      assert_equal picture, plan.fetch('files').fetch("assets/#{bundled.fetch('image')}")
      assert_equal 2, plan.fetch('files').length
      assert_equal picture, effect.fetch('image')
      File.delete(picture)
      assert_raises(MotionGate::InvalidEdit) { MotionGate::ProjectArchive.new(state, sequence).plan }
    end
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
