# frozen_string_literal: true

require 'digest'
require 'fileutils'
require 'json'
require 'open3'
require 'securerandom'
require 'tmpdir'

module MotionGate
  class PreviewSequence
    TRACKS = %w[voice music sfx].freeze
    KINDS = %w[clip-add clip-trim clip-move clip-split clip-delete audio-add audio-edit audio-delete audio-track].freeze
    MAX_UPLOAD = 250 * 1024 * 1024
    MEDIA_NAME = /\A[0-9a-f]{32}\.(?:mp4|mov|mkv|webm|wav|mp3|m4a|aac|ogg|flac)\z/

    def initialize(source:, mask:, frames:, fps:, cache:, project_file:)
      @source, @mask, @frames, @fps, @cache = source, mask, frames, fps, cache
      @media_root = File.join(File.dirname(project_file), "#{File.basename(project_file, '.json')}-media")
      @conform_lock = Mutex.new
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
        clip.reject { |key, _| %w[captions file mask].include?(key) }.merge('caption_count' => clip.fetch('captions').length)
      end
      sequence.merge('clips' => visible_clips)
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
        left = frame(data.fetch('in'), clip.fetch('frames'))
        right = frame(data.fetch('out'), clip.fetch('frames'))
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
        at = frame(data.fetch('at'), clip.fetch('frames'))
        raise InvalidEdit, 'Поставьте курсор внутри клипа' unless clip['in'] < at && at < clip['out']

        copy = clip.merge('in' => at, 'id' => SecureRandom.hex(8))
        clip['out'] = at
        clips.insert(clips.index(clip)+1, copy)
        tracks.each_value do |track|
          attached = track['items'].select { |item| item['clip'] == clip['id'] }
          track['items'].concat(attached.map { |item| item.merge('clip' => copy['id'], 'id' => SecureRandom.hex(8)) })
        end
      when 'clip-delete'
        raise InvalidEdit, 'В монтаже должен остаться хотя бы один клип' if clips.length == 1

        clips.delete(find(clips, data.fetch('id')))
        tracks.each_value { |track| track['items'].reject! { |item| item['clip'] == data['id'] } }
      else
        audio_edit(state, tracks, data)
      end
      state['captions'] = project_captions(state)
      [0, seconds([old_count, frame_count(state)].max)]
    end

    def keep_caption_edits(state, interval)
      return unless active?(state)

      ranges(state).each do |clip, offset|
        start = seconds(offset)
        ending = start + seconds(clip['out']-clip['in'])
        next unless interval[0] < ending && interval[1] > start

        left, right = [clip['in'], clip['out']].map { |value| seconds(value) }
        outside = crop_cues(clip['captions'], 0, left, 0) + crop_cues(clip['captions'], right, seconds(clip['frames']), 0)
        updated = crop_cues(state.fetch('captions'), start, ending, left-start)
        clip['captions'] = (outside + updated).sort_by { |cue| cue['start'] }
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

    private

    def seed(state)
      {'clips' => [{'id' => 'source', 'label' => File.basename(@source), 'frames' => @frames,
                    'in' => 0, 'out' => @frames, 'captions' => state.fetch('captions')}],
       'tracks' => TRACKS.to_h { |track| [track, {'gain_db' => 0, 'mute' => false, 'items' => []}] }}
    end

    def ranges(state)
      cursor = 0
      state.fetch('sequence').fetch('clips').map do |clip|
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
            word['start'] >= 0 && word['end'] > word['start'] && word['end'] <= duration+0.05 } &&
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
          next unless end_word > start_word

          word.merge('start' => (start_word+offset).round(6), 'end' => (end_word+offset).round(6))
        end.compact
        next if words.empty?

        cue.merge('start' => (start+offset).round(6), 'end' => (ending+offset).round(6),
                  'words' => words, 'text' => words.map { |word| word['text'] }.join(' '))
      end.compact
    end

    def project_captions(state)
      ranges(state).flat_map do |clip, offset|
        left, right = [clip['in'],clip['out']].map { |value| seconds(value) }
        crop_cues(clip.fetch('captions'), left, right, seconds(offset)-left)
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
      sample_count = ->(time) { (time * 48_000).round }
      silence = 'anullsrc=r=48000:cl=stereo'
      format = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo'
      size = "scale=#{width}:#{height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=#{width}:#{height}:(ow-iw)/2:(oh-ih)/2,setsar=1"
      timing = "fps=#{@fps},tpad=stop_mode=clone:stop_duration=1"
      base_audio = state.fetch('timeline').fetch('source_audio', {})
      base_gain = base_audio['mute'] || tracks['voice']['mute'] ? 0 :
        db(base_audio.fetch('gain_db', 0)+tracks['voice']['gain_db'])
      ranges.each_with_index do |(clip, offset), index|
        left = seconds(clip['in'])
        count = clip['out']-clip['in']
        native = clip_path(clip)
        n = add.call(native, left)
        filters << "[#{n}:V:0]#{timing},trim=end_frame=#{count},setpts=N/#{@fps}/TB,#{size},format=yuv420p[v#{index}]"
        if (mask = mask_path(clip))
          m = add.call(mask, left)
          filters << "[#{m}:V:0]#{timing},trim=end_frame=#{count},setpts=N/#{@fps}/TB,#{size},format=gray[m#{index}]"
        else
          filters << "color=black:s=#{width}x#{height}:r=#{@fps},trim=end_frame=#{count},format=gray[m#{index}]"
        end
        samples = sample_count.call(seconds(offset+count))-sample_count.call(seconds(offset))
        source = probe(native)['audio'] ? "[#{n}:a:0]#{format}" : silence
        filters << "#{source},apad,atrim=end_sample=#{samples},asetpts=N/SR/TB,volume=#{base_gain}[a#{index}]"
      end
      count = ranges.length
      %w[v m a].each do |role|
        labels = count.times.map { |i| "[#{role}#{i}]" }.join
        concat = role == 'a' ? 'v=0:a=1' : 'v=1:a=0'
        filters << "#{labels}concat=n=#{count}:#{concat}[#{role}base]"
      end
      mixed = ['[abase]']
      tracks.each do |_role, track|
        next if track['mute']

        track.fetch('items').each do |item|
          mapping = audio_range(item, ranges, seconds(total))
          next unless mapping

          at, cut, length = mapping
          n = add.call(media(item['file']))
          start = sample_count.call(item['in'])
          ending = sample_count.call(item['out'])
          filter = "[#{n}:a:0]#{format},atrim=start_sample=#{start}:end_sample=#{ending},asetpts=N/SR/TB"
          filter += ",afade=t=in:st=0:d=#{precise(item['fade_in'])}" if item['fade_in'].positive?
          filter += ",afade=t=out:st=#{precise(item['out']-item['in']-item['fade_out'])}:d=#{precise(item['fade_out'])}" if item['fade_out'].positive?
          filter += ",atrim=start_sample=#{sample_count.call(cut)}:end_sample=#{sample_count.call(cut+length)},asetpts=N/SR/TB"
          filter += ",volume=#{db(track['gain_db']+item['gain_db'])},adelay=#{sample_count.call(at)}S:all=1"
          tag = "[mix#{mixed.length}]"
          filters << filter+tag
          mixed << tag
        end
      end
      filters << "#{mixed.join}amix=inputs=#{mixed.length}:duration=first:normalize=0,alimiter=limit=0.95:level=false:latency=true[aout]"
      command = ['ffmpeg', '-v', 'error', '-nostdin', '-filter_complex_threads', '2', *input,
                 '-filter_complex', filters.join(';'), '-map', '[vbase]', '-map', '[aout]',
                 '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-threads', '2',
                 '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-y', output, '-map', '[mbase]', '-c:v', 'ffv1', '-threads', '2', '-y', matte]
      _, diagnostic, status = Open3.capture3(*command)
      raise RenderFailure, "Не удалось собрать монтаж: #{diagnostic}" unless status.success?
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
