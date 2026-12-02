# frozen_string_literal: true

require 'digest'
require 'fileutils'
require 'json'
require 'open3'
require 'securerandom'
require 'tmpdir'
require_relative 'reference_effects'
require_relative 'legion_preset'

module MotionGate
  class PreviewSequence
    TRACKS = %w[voice music sfx].freeze
    KINDS = %w[clip-add clip-trim clip-move clip-split clip-delete clip-framing reference-rhythm audio-add audio-edit audio-delete audio-track].freeze
    MAX_UPLOAD = 250 * 1024 * 1024
    MEDIA_NAME = /\A[0-9a-f]{32}\.(?:mp4|mov|mkv|webm|wav|mp3|m4a|aac|ogg|flac)\z/

    def initialize(source:, mask:, frames:, fps:, cache:, project_file:)
      @source, @mask, @frames, @fps, @cache = source, mask, frames, fps, cache
      @media_root = File.join(File.dirname(project_file), "#{File.basename(project_file, '.json')}-media")
      @conform_lock = Mutex.new
      @audio_lock = Mutex.new
    end

    def active?(state)
      state.key?('sequence')
    end

    def frame_count(state)
      active?(state) ? ranges(state).sum { |clip, _| clip['out']-clip['in'] } : @frames
    end

    def seconds(frames)
      frames.fdiv(@fps)
    end

    def view(state)
      sequence = state['sequence'] || seed(state)
      visible_clips = sequence['clips'].map do |clip|
        clip.reject { |key, _| %w[captions file mask caption_link].include?(key) }.merge(
          'brand' => state.fetch('clip_brands', {})[clip.fetch('id')],
          'caption_count' => clip.fetch('captions').length, 'look' => state.fetch('clip_looks', {})[clip.fetch('id')])
      end
      sequence.merge('clips' => visible_clips)
    end

    def clip_interval(state, id)
      clip, offset = ranges(state).find { |item, _| item['id'] == id }
      raise InvalidEdit, 'Клип не найден' unless clip

      [seconds(offset), seconds(offset+clip.fetch('out')-clip.fetch('in'))]
    end

    def look_ranges(state)
      looks = state.fetch('clip_looks', {})
      return [] if looks.empty?

      ranges(state).map do |clip, offset|
        look = looks[clip.fetch('id')]
        next unless look

        look.merge('start' => seconds(offset), 'end' => seconds(offset+clip.fetch('out')-clip.fetch('in')))
      end.compact
    end

    # Keep overrides on clip IDs. Resolve joins against the current sequence so a
    # reorder, trim or a change to the project default also updates its neighbours.
    def edit_brand(state, data)
      id = data.fetch('clip')
      start, = clip_interval(state, id)
      value = data.fetch('brand')
      choices = LegionPreset::BRAND_OPTIONS
      unless value.is_a?(Hash) && (value.keys - choices.keys - ['fade']).empty? &&
             choices.all? { |key, options| !value.key?(key) || options.key?(value[key]) }
        raise InvalidEdit, 'Выберите фон и логотип из каталога Легиона'
      end
      fade = numeric(value.fetch('fade', 0), 0, 3)
      override = value.reject { |key, _| key == 'fade' }
      override['fade'] = fade if fade.positive?
      all = state['clip_brands'] ||= {}
      override.empty? ? all.delete(id) : all[id] = override
      [start, seconds(frame_count(state))]
    end

    def brand_ranges(state)
      overrides = state.fetch('clip_brands', {})
      return [] if overrides.empty?

      defaults = state.fetch('timeline').fetch('legion_brand', {'background'=>'source', 'logo'=>'classic'})
      rows = ranges(state).map do |clip, offset|
        own = overrides.fetch(clip.fetch('id'), {})
        defaults.merge(own).merge('start' => seconds(offset), 'end' => seconds(offset + clip['out'] - clip['in']))
      end
      previous = nil
      rows.chunk { |row| row.fetch('background') }.each do |background, group|
        first = group.first.fetch('start')
        length = ((group.last.fetch('end') - first) * @fps).round
        frames = [(group.first.fetch('fade', 0) * @fps).round, length].min
        if previous && frames > 1
          finish = first + seconds(frames - 1)
          group.take_while { |row| row['start'] < finish }.each do |row|
            row['transition'] = {'from' => previous, 'start' => first, 'end' => finish}
          end
        end
        previous = background
      end
      rows.each { |row| row.delete('fade') }
    end

    def upload(extension)
      name = "#{SecureRandom.hex(16)}.#{extension}"
      raise InvalidEdit, 'Выберите поддерживаемый видео- или аудиофайл' unless MEDIA_NAME.match?(name)

      FileUtils.mkdir_p(@media_root)
      file = File.join(@media_root, name)
      written = 0
      stored = false
      File.open(file, File::WRONLY | File::CREAT | File::EXCL, 0o600) do |output|
        yield lambda { |bytes|
          written += bytes.bytesize
          raise InvalidEdit, 'Файл должен занимать не более 250 МБ' if written > MAX_UPLOAD

          output.write(bytes)
        }
      end
      raise InvalidEdit, 'Пустой файл' if written.zero?

      info = probe(file)
      unless info['video'] || info['audio']
        raise InvalidEdit, 'FFmpeg не нашёл видео или звук в файле'
      end

      stored = true
      info.merge('file' => name)
    ensure
      FileUtils.rm_f(file) if file && !stored
    end

    def edit(state, data)
      return edit_reference(state, data) if data.fetch('kind') == 'reference-rhythm'

      state['sequence'] ||= seed(state)
      clips = state['sequence']['clips']
      tracks = state['sequence']['tracks']
      old_count = frame_count(state)
      case data.fetch('kind')
      when 'clip-add'
        name = data.fetch('file')
        info = probe(media(name))
        raise InvalidEdit, 'Нужен видеофайл' unless info['video']

        frames = (info.fetch('duration') * @fps).round
        raise InvalidEdit, 'Клип должен содержать хотя бы один кадр' if frames.zero?

        mask = data['mask']
        unless mask.nil? || mask.empty?
          matte = probe(media(mask))
          unless matte['video'] && (matte.fetch('duration') * @fps).round >= frames
            raise InvalidEdit, 'Маска должна покрывать весь исходный клип'
          end
        end
        clips << {'id' => SecureRandom.hex(8), 'label' => label(data.fetch('label')), 'file' => name,
                  'mask' => mask, 'frames' => frames, 'in' => 0, 'out' => frames,
                  'captions' => captions(data.fetch('captions', []), seconds(frames))}
      when 'clip-trim'
        clip = find(clips, data.fetch('id'))
        left = edit_frame(data, 'in', clip.fetch('frames'))
        right = edit_frame(data, 'out', clip.fetch('frames'))
        raise InvalidEdit, 'Конец клипа должен быть после начала' unless right > left

        clip.merge!('in' => left, 'out' => right)
      when 'clip-move'
        clip = find(clips, data.fetch('id'))
        index = data.fetch('index')
        raise InvalidEdit, 'Неверная позиция клипа' unless index.is_a?(Integer) && index.between?(0, clips.length-1)

        clips.delete(clip)
        clips.insert(index, clip)
      when 'clip-split'
        clip = find(clips, data.fetch('id'))
        at = edit_frame(data, 'at', clip.fetch('frames'))
        raise InvalidEdit, 'Поставьте курсор внутри клипа' unless clip['in'] < at && at < clip['out']

        split_clip(state, clips, tracks, clip, at)
      when 'clip-framing'
        clip = find(clips, data.fetch('id'))
        zoom = numeric(data.fetch('zoom'), 1, 1.4)
        if zoom == 1
          clip.delete('zoom')
        else
          clip['zoom'] = zoom
        end
      when 'clip-delete'
        raise InvalidEdit, 'В монтаже должен остаться хотя бы один клип' if clips.length == 1

        clips.delete(find(clips, data.fetch('id')))
        state['clip_looks']&.delete(data.fetch('id'))
        state['clip_brands']&.delete(data.fetch('id'))
        tracks.each_value { |track| track['items'].reject! { |item| item['clip'] == data['id'] } }
      else
        audio_edit(state, tracks, data)
      end
      state['captions'] = project_captions(state)
      [0, seconds([old_count, frame_count(state)].max)]
    end

    def reference_plan(state, data)
      duration = numeric(data.fetch('reference_duration'), 0.5, LegionPreset::REFERENCE_LIMIT)
      preset = data['preset']
      raise InvalidEdit, 'Неизвестный пресет монтажа' unless preset.nil? || preset == 'legion'

      legion = LegionPreset.new(data, @fps) if preset
      cuts = data.fetch('cuts')
      unless cuts.is_a?(Array) && cuts.length <= 60 &&
             cuts.all? { |at| at.is_a?(Numeric) && at.finite? && at.positive? && at < duration }
        raise InvalidEdit, 'Выберите до 60 склеек внутри референса'
      end

      total = frame_count(state)
      joins = ranges(state).map(&:last) << total
      minimum = [(@fps * 0.25).ceil, 1].max
      limit = (@fps * 0.45).floor
      cues = state.fetch('captions')
      selected = {}
      rows = cuts.uniq.sort.map do |at|
        requested = (at.fdiv(duration) * total).round
        row = {'at' => at, 'requested' => requested}
        close_join = joins.min_by { |point| (point-requested).abs }
        if legion && requested < (legion.opening_hold*@fps).ceil && (close_join.zero? || requested != close_join)
          next row.merge('status' => 'skipped', 'reason' => 'opening')
        end
        if (close_join-requested).abs <= [minimum-1, limit].max
          next row.merge('frame' => close_join, 'status' => 'existing')
        end

        range = [[requested-limit, minimum].max, [requested+limit, total-minimum].min]
        used = joins + selected.keys
        candidates = (range[0]..range[1]).select do |point|
          used.none? { |cut| (cut-point).abs < minimum } && (!legion || legion.paced?(point, used, total))
        end
        ordered = candidates.sort_by { |point| [(point-requested).abs, point] }
        candidate = ordered.find { |point| cut_outside_captions?(cues, seconds(point)) }
        # A visual split in a continuous take can carry the same cue across the cut.
        candidate ||= ordered.first if legion
        if candidate
          selected[candidate] = at
          row.merge('frame' => candidate, 'status' => candidate == requested ? 'cut' : 'adjusted')
        else
          row.merge('status' => 'skipped', 'reason' => candidates.empty? && legion ? 'pace' : 'caption')
        end
      end
      timeline = state.fetch('timeline')
      existing = timeline.fetch('effects', [])
      analysis = ReferenceEffects.new(seconds(total), @fps, duration, existing)
      effects = analysis.plan(data.fetch('events', []))
      frames = selected.keys.sort
      plan = {'frames' => frames, 'rows' => rows, 'fps' => @fps, 'effects' => effects}
      if legion
        effects.replace(legion.pace_events(effects, frames))
        plan['accents'] = legion.accents(frames, selected, existing + effects, total)
        plan['legion_brand'] = legion.brand unless timeline['legion_brand'] == legion.brand
        plan['caption_change'] = legion.caption_change?(timeline)
      end
      plan
    end

    def keep_caption_edits(state, interval)
      return unless active?(state)

      caption_ranges(state).each do |clips, offset|
        first = clips.first
        left, right = [first['in'], clips.last['out']].map { |value| seconds(value) }
        start = seconds(offset)
        ending = start + right-left
        next unless interval[0] < ending && interval[1] > start

        source = first['captions']
        outside = crop_cues(source, 0, left, 0) + crop_cues(source, right, seconds(first['frames']), 0)
        updated = crop_cues(state.fetch('captions'), start, ending, left-start)
        shared = (outside + updated).sort_by { |cue| cue['start'] }
        clips.each { |clip| clip['captions'] = shared }
      end
    end

    def package_files(state)
      sequence = state['sequence']
      if sequence
        names = sequence.fetch('clips').flat_map { |clip| [clip['file'], clip['mask']] }
        names += sequence.fetch('tracks').values.flat_map { |track| track.fetch('items').map { |item| item.fetch('file') } }
        names.compact.reject(&:empty?).uniq.each { |name| media(name) }
      end
      Dir.glob(File.join(@media_root, '*')).each_with_object({}) do |file, result|
        name = File.basename(file)
        result[name] = media(name) if MEDIA_NAME.match?(name)
      end
    end

    def conform(state, width)
      return [@source, @mask] unless active?(state)

      sequence = state.fetch('sequence')
      files = sequence.fetch('clips').flat_map { |clip| [clip_path(clip), mask_path(clip)] }.compact
      files += sequence.fetch('tracks').values.flat_map { |track| track.fetch('items').map { |item| media(item['file']) } }
      stamp = files.uniq.map { |path| stat = File.stat(path); [path, stat.mtime.to_f, stat.size] }
      config = state.fetch('timeline').fetch('source_audio', {})
      layout = sequence.fetch('clips').map { |clip| clip.reject { |key, _| key == 'captions' } }
      key = Digest::SHA256.hexdigest(JSON.generate([layout, sequence['tracks'], config, stamp, width, @fps]))[0, 24]
      root = File.join(@cache, "sequence-#{key}")
      source, matte = [File.join(root, 'source.mp4'), File.join(root, 'mask.mkv')]
      @conform_lock.synchronize do
        unless File.file?(source) && File.file?(matte)
          Dir.mktmpdir('conform-', @cache) do |temp|
            render(state, width, File.join(temp, 'source.mp4'), File.join(temp, 'mask.mkv'))
            FileUtils.mkdir_p(root)
            %w[source.mp4 mask.mkv].each { |name| File.rename(File.join(temp, name), File.join(root, name)) }
          end
        end
      end
      [source, matte]
    end

    def audio_analysis(state)
      sequence = state['sequence'] || seed(state)
      layout = sequence.fetch('clips').map { |clip| clip.reject { |key, _| %w[label captions mask].include?(key) } }
      files = layout.map { |clip| clip_path(clip) }
      files.concat(sequence.fetch('tracks').values.flat_map { |track| track.fetch('items').map { |item| media(item.fetch('file')) } })
      stamp = files.uniq.map { |path| stat = File.stat(path); [path, stat.mtime.to_f, stat.size] }
      key = Digest::SHA256.hexdigest(JSON.generate([layout, sequence['tracks'], state.fetch('timeline')['source_audio'], stamp]))
      @audio_lock.synchronize do
        if @audio_key != key
          @audio_analysis = Dir.mktmpdir('audio-', @cache) do |temp|
            paths = (TRACKS + ['master']).map { |role| File.join(temp, "#{role}.pcm") }
            analyze_audio(state.merge('sequence' => sequence), paths)
          end
          @audio_key = key
        end
        @audio_analysis
      end
    end

    private

    def edit_reference(state, data)
      plan = reference_plan(state, data)
      frames, effects, accents = plan.values_at('frames', 'effects', 'accents')
      if frames.empty? && effects.empty? && !plan['caption_change'] && !plan['legion_brand']
        raise InvalidEdit, 'В плане нет новых склеек, приёмов или оформления'
      end

      unless frames.empty?
        sequence = state['sequence'] ||= seed(state)
        zoom = data.fetch('zoom', data['preset'] ? LegionPreset::DEFAULTS.fetch('zoom') : 1)
        apply_reference(sequence.fetch('clips'), sequence.fetch('tracks'), state, plan, zoom, join_captions: data['preset'] == 'legion')
        state['captions'] = project_captions(state)
      end
      apply_reference_effects(state, plan, data) unless effects.empty?
      apply_legion_accents(state, accents) if accents && !accents.empty?
      state.fetch('timeline')['legion_brand'] = plan['legion_brand'] if plan['legion_brand']
      LegionPreset.apply_caps(state.fetch('timeline')) if plan['caption_change']
      [0, seconds(frame_count(state))]
    end

    def apply_legion_accents(state, accents)
      effects = state.fetch('timeline')['effects'] ||= []
      tracks = state.fetch('sequence').fetch('tracks')
      clips = ranges(state).to_h { |clip, offset| [offset, clip] }
      files = {}
      accents.each do |accent|
        variant, kind = accent.values_at('transition', 'sound')
        if variant
          effects << {'type' => 'transition', 'variant' => variant, 'start' => accent['start'], 'end' => accent['end'],
                      'color' => LegionPreset::DEFAULTS.dig('caption_look', 'accent'), 'plane' => 'front', 'z_index' => 80}
        end
        next unless kind

        clip = clips.fetch(accent.fetch('frame'))
        file = files[kind] ||= legion_sound_file(kind)
        label, duration, gain = LegionPreset::SOUNDS.fetch(kind)
        tracks.fetch('sfx').fetch('items') << {'id' => SecureRandom.hex(8), 'label' => label, 'file' => file,
          'length' => duration, 'clip' => clip.fetch('id'), 'at' => seconds(clip.fetch('in')), 'in' => 0,
          'out' => duration, 'gain_db' => gain, 'fade_in' => 0, 'fade_out' => 0}
      end
    end

    def legion_sound_file(kind)
      wave = LegionPreset.wave(kind)
      name = "#{Digest::SHA256.hexdigest(wave)[0,32]}.wav"
      FileUtils.mkdir_p(@media_root)
      path = File.join(@media_root, name)
      return name if File.file?(path) && !File.symlink?(path) && File.binread(path) == wave

      Dir.mktmpdir('legion-sfx-', @media_root) do |directory|
        temp = File.join(directory, name)
        File.binwrite(temp, wave)
        File.rename(temp, path)
      end
      name
    end

    def cut_outside_captions?(cues, at)
      cues.none? { |cue| cue['start'] < at-1e-7 && at+1e-7 < cue['end'] }
    end

    def split_clip(state, clips, tracks, clip, at)
      copy = clip.merge('in' => at, 'id' => SecureRandom.hex(8))
      clip['out'] = at
      clips.insert(clips.index(clip)+1, copy)
      brands = state['clip_brands']
      brands[copy['id']] = brands[clip['id']].dup if brands&.key?(clip['id'])
      looks = state['clip_looks']
      looks[copy['id']] = looks[clip['id']].dup if looks&.key?(clip['id'])
      tracks.each_value do |track|
        attached = track['items'].select { |item| item['clip'] == clip['id'] }
        track['items'].concat(attached.map { |item| item.merge('clip' => copy['id'], 'id' => SecureRandom.hex(8)) })
      end
    end

    def apply_reference_effects(state, plan, data)
      effects = plan.fetch('effects')
      raise InvalidEdit, 'В плане нет новых склеек или приёмов' if effects.empty?

      screens = data.fetch('screens', [])
      raise InvalidEdit, 'Допустимо до трёх скриншотов' unless screens.is_a?(Array) && screens.length <= 3

      renderer = ReferenceEffects.new(seconds(frame_count(state)), @fps, data.fetch('reference_duration'),
                                      (state.fetch('timeline')['effects'] ||= []))
      renderer.apply(effects, screens)
    end

    def apply_reference(clips, tracks, state, plan, zoom, join_captions:)
      cuts = plan.fetch('frames')
      raise InvalidEdit, 'В плане нет новых склеек' if cuts.empty?

      zoom = numeric(zoom, 1, 1.4)
      cuts.each do |cut|
        clip, offset = ranges(state).find do |item, position|
          position < cut && cut < position+item['out']-item['in']
        end
        clip['caption_link'] ||= clip.fetch('id') if join_captions
        split_clip(state, clips, tracks, clip, clip['in']+cut-offset)
      end
      return if zoom == 1

      ranges(state).each do |clip, offset|
        section = cuts.bsearch_index { |cut| cut > offset } || cuts.length
        clip['zoom'] ||= zoom if section.odd?
      end
    end

    def seed(state)
      {'clips' => [{'id' => 'source', 'label' => File.basename(@source), 'frames' => @frames,
                    'in' => 0, 'out' => @frames, 'captions' => state.fetch('captions')}],
       'tracks' => TRACKS.to_h { |track| [track, {'gain_db' => 0, 'mute' => false, 'items' => []}] }}
    end

    def ranges(state)
      cursor = 0
      (state['sequence'] || seed(state)).fetch('clips').map do |clip|
        pair = [clip, cursor]
        cursor += clip['out']-clip['in']
        pair
      end
    end

    def media(name)
      unless name.is_a?(String) && MEDIA_NAME.match?(name)
        raise InvalidEdit, 'Выберите файл, загруженный в проект'
      end

      path = File.join(@media_root, name)
      raise InvalidEdit, 'Файл проекта не найден' unless File.file?(path) && !File.symlink?(path)

      path
    end

    def clip_path(clip)
      clip['file'] ? media(clip['file']) : @source
    end

    def mask_path(clip)
      return @mask unless clip['file']

      media(clip['mask']) unless clip['mask'].nil? || clip['mask'].empty?
    end

    def probe(path)
      output, diagnostic, status = Open3.capture3('ffprobe', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_streams', '-show_format', '-of', 'json', path)
      raise InvalidEdit, "Не удалось открыть медиа: #{diagnostic.lines.first.to_s.strip}" unless status.success?

      info = JSON.parse(output)
      duration = Float(info.fetch('format').fetch('duration'))
      raise InvalidEdit, 'У файла нет пригодной длительности' unless duration.finite? && duration.positive?

      streams = info.fetch('streams')
      {'duration' => duration, 'video' => streams.any? { |stream| stream['codec_type'] == 'video' && stream.dig('disposition', 'attached_pic') != 1 },
       'audio' => streams.any? { |stream| stream['codec_type'] == 'audio' }}
    rescue KeyError, ArgumentError
      raise InvalidEdit, 'Не удалось определить длительность медиа'
    end

    def find(items, id)
      items.find { |item| item['id'] == id } || raise(InvalidEdit, 'Элемент монтажа не найден')
    end

    def label(value)
      unless value.is_a?(String) && value.length.between?(1, 160) && !value.match?(/[[:cntrl:]]/)
        raise InvalidEdit, 'Введите имя одним текстовым полем до 160 символов'
      end

      value
    end

    def numeric(value, min, max)
      unless value.is_a?(Numeric) && value.finite? && value.between?(min, max)
        raise InvalidEdit, "Ожидается значение от #{min} до #{max}"
      end

      value
    end

    def frame(value, max)
      numeric(value, 0, seconds(max)+0.00001)
      (value * @fps).round
    end

    def edit_frame(data, name, max)
      field = "#{name}_frame"
      return frame(data.fetch(name), max) unless data.key?(field)

      value = data.fetch(field)
      raise InvalidEdit, 'Нужен целый номер кадра в пределах клипа' unless value.is_a?(Integer) && value.between?(0, max)

      value
    end

    def audio_edit(state, tracks, data)
      track = tracks[data.fetch('track')] || raise(InvalidEdit, 'Звуковая дорожка не найдена')
      items = track.fetch('items')
      kind = data.fetch('kind')
      if kind == 'audio-track'
        mute = data.fetch('mute')
        raise InvalidEdit, 'Некорректный переключатель дорожки' unless [true, false].include?(mute)

        track.merge!('gain_db' => numeric(data.fetch('gain_db'), -36, 12), 'mute' => mute)
        return
      end
      if kind == 'audio-delete'
        items.delete(find(items, data.fetch('id')))
        return
      end

      if kind == 'audio-add'
        file = data.fetch('file')
        info = probe(media(file))
        raise InvalidEdit, 'В файле нет звука' unless info['audio']

        item = {'id' => SecureRandom.hex(8), 'file' => file, 'length' => info.fetch('duration')}
      else
        item = find(items, data.fetch('id'))
      end
      clip_id = data.fetch('clip', '')
      maximum = clip_id.empty? ? seconds(frame_count(state)) :
        seconds(find(state['sequence']['clips'], clip_id).fetch('frames'))
      left = numeric(data.fetch('in', 0), 0, item['length'])
      right = numeric(data.fetch('out', item['length']), 0, item['length']+0.00001)
      raise InvalidEdit, 'Аудиофрагмент должен длиться хотя бы 10 мс' if right-left < 0.01

      fade_in = numeric(data.fetch('fade_in', 0), 0, right-left)
      fade_out = numeric(data.fetch('fade_out', 0), 0, right-left)
      item.merge!('label' => label(data.fetch('label')), 'at' => numeric(data.fetch('at'), 0, maximum),
                  'in' => left, 'out' => right, 'gain_db' => numeric(data.fetch('gain_db', 0), -36, 12),
                  'fade_in' => fade_in, 'fade_out' => fade_out, 'clip' => clip_id)
      items << item if kind == 'audio-add'
    end

    def captions(value, duration)
      unless value.is_a?(Array) && value.all? { |cue|
        cue.is_a?(Hash) && cue['words'].is_a?(Array) && !cue['words'].empty? &&
          cue['words'].all? { |word| word.is_a?(Hash) && word['text'].is_a?(String) && !word['text'].strip.empty? &&
            [word['start'],word['end']].all? { |time| time.is_a?(Numeric) && time.finite? } &&
            word['start'] >= 0 && word['end'] >= word['start'] && word['end'] <= duration+0.05 } &&
          [cue['start'],cue['end']].all? { |time| time.is_a?(Numeric) && time.finite? } &&
          cue['start'] >= 0 && cue['end'] > cue['start'] && cue['end'] <= duration+0.05
      }
        raise InvalidEdit, 'Загрузите CAPS JSON с таймкодами слов в пределах исходного клипа'
      end

      value.sort_by { |cue| cue['start'] }
    end

    def crop_cues(cues, left, right, offset)
      return [] unless right > left

      cues.map do |cue|
        start, ending = [cue['start'], left].max, [cue['end'], right].min
        next unless ending > start

        words = cue.fetch('words').map do |word|
          start_word = [word['start'], start].max
          end_word = [word['end'], ending].min
          point_word = word['start'] == word['end'] && start <= word['start'] && word['start'] < ending
          next unless end_word > start_word || point_word

          word.merge('start' => (start_word+offset).round(6), 'end' => (end_word+offset).round(6))
        end.compact
        next if words.empty?

        cue.merge('start' => (start+offset).round(6), 'end' => (ending+offset).round(6),
                  'words' => words, 'text' => words.map { |word| word['text'] }.join(' '))
      end.compact
    end

    def caption_ranges(state)
      ranges(state).each_with_object([]) do |(clip, offset), groups|
        previous = groups.last&.first&.last
        if previous && clip['caption_link'] && clip['caption_link'] == previous['caption_link'] &&
           previous['out'] == clip['in'] && previous['file'] == clip['file'] && previous['captions'] == clip['captions']
          groups.last.first << clip
        else
          groups << [[clip], offset]
        end
      end
    end

    def project_captions(state)
      caption_ranges(state).flat_map do |clips, offset|
        first = clips.first
        left, right = [first['in'], clips.last['out']].map { |value| seconds(value) }
        crop_cues(first.fetch('captions'), left, right, seconds(offset)-left)
      end
    end

    def render(state, width, output, matte)
      tracks = state.fetch('sequence').fetch('tracks')
      ranges = ranges(state)
      height = (width * 8.0/9).round*2
      total = frame_count(state)
      input = []
      filters = []
      add = lambda do |path, seek = 0|
        index = input.count('-i')
        input.concat(['-threads', '2', '-protocol_whitelist', 'file,pipe'])
        input.concat(['-ss', precise(seek)]) if seek.positive?
        input.concat(['-i', path])
        index
      end
      size = "scale=#{width}:#{height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=#{width}:#{height}:(ow-iw)/2:(oh-ih)/2,setsar=1"
      timing = "fps=#{@fps},tpad=stop_mode=clone:stop_duration=1"
      natives = ranges.each_with_index.map do |(clip, _offset), index|
        left = seconds(clip['in'])
        count = clip['out']-clip['in']
        n = add.call(clip_path(clip), left)
        framing = size
        if (zoom = clip['zoom'])
          zoom = numeric(zoom, 1, 1.4)
          cropped_w, cropped_h = [width, height].map { |dimension| (dimension / zoom / 2).floor * 2 }
          framing += ",crop=#{cropped_w}:#{cropped_h},scale=#{width}:#{height},setsar=1"
        end
        filters << "[#{n}:V:0]#{timing},trim=end_frame=#{count},setpts=N/#{@fps}/TB,#{framing},format=yuv420p[v#{index}]"
        if (mask = mask_path(clip))
          m = add.call(mask, left)
          filters << "[#{m}:V:0]#{timing},trim=end_frame=#{count},setpts=N/#{@fps}/TB,#{framing},format=gray[m#{index}]"
        else
          filters << "color=black:s=#{width}x#{height}:r=#{@fps},trim=end_frame=#{count},format=gray[m#{index}]"
        end
        n
      end
      count = ranges.length
      %w[v m].each do |role|
        labels = count.times.map { |i| "[#{role}#{i}]" }.join
        filters << "#{labels}concat=n=#{count}:v=1:a=0[#{role}base]"
      end
      stems = audio_filters(state, ranges, total, natives, add, filters)
      filters << "#{stems.values.join}amix=inputs=3:duration=first:normalize=0,alimiter=limit=0.95:level=false:latency=true[aout]"
      command = ['ffmpeg', '-v', 'error', '-nostdin', '-filter_complex_threads', '2', *input,
                 '-filter_complex', filters.join(';'), '-map', '[vbase]', '-map', '[aout]',
                 '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-threads', '2',
                 '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-y', output, '-map', '[mbase]', '-c:v', 'ffv1', '-threads', '2', '-y', matte]
      _, diagnostic, status = Open3.capture3(*command)
      raise RenderFailure, "Не удалось собрать монтаж: #{diagnostic}" unless status.success?
    end

    def audio_filters(state, ranges, total, natives, add, filters)
      source_audio = state.fetch('timeline').fetch('source_audio', {})
      tracks = state.fetch('sequence').fetch('tracks')
      voice = tracks.fetch('voice')
      gain = source_audio['mute'] || voice['mute'] ? 0 : db(source_audio.fetch('gain_db', 0)+voice['gain_db'])
      silence = 'anullsrc=r=48000:cl=stereo'
      format = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo'
      samples = ->(time) { (time * 48_000).round }
      length = samples.call(seconds(total))
      ranges.each_with_index do |(clip, offset), index|
        count = clip['out']-clip['in']
        clip_samples = samples.call(seconds(offset+count))-samples.call(seconds(offset))
        source = probe(clip_path(clip))['audio'] ? "[#{natives[index]}:a:0]#{format}" : silence
        filters << "#{source},apad,atrim=end_sample=#{clip_samples},asetpts=N/SR/TB,volume=#{gain}[a#{index}]"
      end
      filters << "#{ranges.each_index.map { |i| "[a#{i}]" }.join}concat=n=#{ranges.length}:v=0:a=1[abase]"
      TRACKS.to_h do |role|
        track = tracks.fetch(role)
        base = role == 'voice' ? '[abase]' : "[#{role}base]"
        filters << "#{silence},atrim=end_sample=#{length}[#{role}base]" unless role == 'voice'
        parts = [base]
        unless track['mute']
          track.fetch('items').each do |item|
            mapping = audio_range(item, ranges, seconds(total))
            next unless mapping

            at, cut, duration = mapping
            n = add.call(media(item['file']))
            filter = "[#{n}:a:0]#{format},atrim=start_sample=#{samples.call(item['in'])}:end_sample=#{samples.call(item['out'])},asetpts=N/SR/TB"
            filter += ",afade=t=in:st=0:d=#{precise(item['fade_in'])}" if item['fade_in'].positive?
            filter += ",afade=t=out:st=#{precise(item['out']-item['in']-item['fade_out'])}:d=#{precise(item['fade_out'])}" if item['fade_out'].positive?
            filter += ",atrim=start_sample=#{samples.call(cut)}:end_sample=#{samples.call(cut+duration)},asetpts=N/SR/TB"
            filter += ",volume=#{db(track['gain_db']+item['gain_db'])},adelay=#{samples.call(at)}S:all=1"
            tag = "[#{role}#{parts.length}]"
            filters << filter+tag
            parts << tag
          end
        end
        filters << "#{parts.join}amix=inputs=#{parts.length}:duration=first:normalize=0[#{role}]"
        [role, "[#{role}]"]
      end
    end

    def analyze_audio(state, paths)
      clip_ranges = ranges(state)
      total = frame_count(state)
      input = []
      filters = []
      add = lambda do |path, seek = 0|
        index = input.count('-i')
        input.concat(['-threads', '2', '-protocol_whitelist', 'file,pipe'])
        input.concat(['-ss', precise(seek)]) if seek.positive?
        input.concat(['-i', path])
        index
      end
      natives = clip_ranges.map { |clip, _| add.call(clip_path(clip), seconds(clip['in'])) }
      stems = audio_filters(state, clip_ranges, total, natives, add, filters)
      stems.each { |role, tag| filters << "#{tag}asplit=2[show#{role}][mix#{role}]" }
      filters << "#{TRACKS.map { |role| "[mix#{role}]" }.join}amix=inputs=3:duration=first:normalize=0[master]"
      outputs = TRACKS.zip(paths).flat_map { |role, path| ['-map', "[show#{role}]", '-f', 'f32le', path] }
      outputs.concat(['-map', '[master]', '-f', 'f32le', paths.last])
      _, error, status = Open3.capture3('ffmpeg', '-v', 'error', '-nostdin', '-filter_complex_threads', '2',
                                       *input, '-filter_complex', filters.join(';'), *outputs)
      raise RenderFailure, "Не удалось проверить звук: #{error}" unless status.success?

      # About 100 measurements per second, bounded for long edits. Include both channels.
      bin = [480, (seconds(total)*48_000/24_000).ceil].max
      measured = (TRACKS + ['master']).zip(paths).to_h { |role, path| [role, audio_bins(path, bin)] }
      {'step' => bin.fdiv(48_000), 'tracks' => measured}
    end

    def audio_bins(path, bin)
      values = []
      peak = 0.0
      over = 0
      first_over = nil
      File.open(path, 'rb') do |file|
        while (bytes = file.read(bin * 8))
          low, high = bytes.unpack('e*').minmax
          amplitude = [low.abs, high.abs].max
          peak = [amplitude, peak].max
          if amplitude >= 1
            first_over ||= values.length
            over += 1
          end
          values << amplitude.round(4)
        end
      end
      {'bins' => values, 'peak_db' => peak.positive? ? (20*Math.log10(peak)).round(2) : nil, 'over_bins' => over, 'first_over' => first_over}
    end

    def audio_range(item, ranges, duration)
      position = item['at']
      low, high = 0, duration
      unless item['clip'].empty?
        clip, offset = ranges.find { |entry, _| entry['id'] == item['clip'] }
        return unless clip

        low, high = seconds(offset), seconds(offset + clip['out']-clip['in'])
        position += low-seconds(clip['in'])
      end
      at = [position, low].max
      ending = [position + item['out']-item['in'], high].min
      [at, at-position, ending-at] if ending-at >= 0.0001
    end

    def precise(value)
      format('%.9f', value)
    end

    def db(value)
      precise(10**(value/20.0))
    end
  end
end
