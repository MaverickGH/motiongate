# frozen_string_literal: true

require 'digest'
require 'fileutils'
require 'json'
require 'open3'
require 'tmpdir'

module MotionGate
  CHUNK_SECONDS = 4
  HISTORY_LIMIT = 24
  EDITOR = File.expand_path('../editor', __dir__)
  PROFILES = JSON.parse(File.read(File.join(EDITOR, 'profiles.json'), encoding: 'UTF-8'))

  class InvalidEdit < StandardError; end
  class Conflict < StandardError; end
  class RenderFailure < StandardError; end

  class Edit
    def initialize(state, data, duration)
      @state = state
      @data = data
      @duration = duration
    end

    def apply
      timeline = @state.fetch('timeline')
      kind = @data.fetch('kind')
      return caption if kind == 'caption'
      return change_cue(kind) if %w[caption-split caption-merge caption-boundary].include?(kind)
      return face_overlap(timeline) if kind == 'face-overlap'
      return source_crop(timeline) if kind == 'source-crop'

      effect = indexed(timeline.fetch('effects'))
      if kind == 'panel' && effect['type'] == 'panel'
        panel(effect)
      elsif %w[crop layer].include?(kind) && effect['type'] == 'browser' && effect['variant'] == 'presenter-stage'
        stage_layer(effect, kind)
      else
        raise InvalidEdit, 'Выбранный элемент не поддерживает эту правку'
      end
      [effect.fetch('start'), effect.fetch('end')]
    end

    private

    def number(value, minimum, maximum)
      unless value.is_a?(Numeric) && value.finite? && value.between?(minimum, maximum)
        raise InvalidEdit, "Значение должно быть от #{minimum} до #{maximum}"
      end

      value
    end

    def tuple(value, length)
      raise InvalidEdit, 'Неверное количество значений' unless value.is_a?(Array) && value.length == length

      value
    end

    def text(value, limit)
      unless value.is_a?(String) && value.length <= limit && !value.match?(/[[:cntrl:]]/)
        raise InvalidEdit, "Введите до #{limit} символов в одной строке"
      end

      value.strip
    end

    def indexed(items)
      index = @data.fetch('index')
      raise InvalidEdit, 'Элемент не найден' unless index.is_a?(Integer) && index.between?(0, items.length - 1)

      items.fetch(index)
    end

    def caption
      cue = indexed(@state.fetch('captions'))
      words = cue.fetch('words')
      tuple(@data.fetch('words'), words.length).zip(words).each do |value, word|
        value = text(value, 70)
        raise InvalidEdit, 'Оставьте по одному слову на таймкод' if !value.match?(/\A[^[:space:]]+(?:[[:space:]]+[[:punct:]—–]+)*\z/)

        word['text'] = value.upcase
      end
      cue['text'] = words.map { |word| word.fetch('text') }.join(' ')
      {'bottom' => [240, 1920], 'size' => [56, 150]}.each do |field, limits|
        value = @data[field]
        value.nil? ? cue.delete(field) : cue[field] = number(value, *limits)
      end
      if @data.key?('compact')
        raise InvalidEdit, 'Некорректное уплотнение' unless [true,false].include?(@data['compact'])

        @data['compact'] ? cue['compact'] = true : cue.delete('compact')
      end
      [cue.fetch('start'), cue.fetch('end')]
    end


    def build_cue(base, words, start, ending)
      updated = base.merge('start' => start, 'end' => ending, 'words' => words,
                           'text' => words.map { |word| word.fetch('text') }.join(' '))
      words.length == 1 ? updated['single_word_exception'] = true : updated.delete('single_word_exception')
      updated
    end

    def change_cue(kind)
      cues = @state.fetch('captions')
      left = indexed(cues)
      index = @data.fetch('index')
      first = left.fetch('start')
      ending = left.fetch('end')
      if kind == 'caption-split'
        words = left.fetch('words')
        split = @data.fetch('after')
        unless split.is_a?(Integer) && split.between?(1, words.length - 1)
          raise InvalidEdit, 'Выберите границу между словами'
        end

        boundary = words[split].fetch('start')
        unless boundary - first >= 0.12 && ending - boundary >= 0.12
          raise InvalidEdit, 'Слишком короткая реплика после разреза'
        end

        cues[index, 1] = [build_cue(left, words.take(split), first, boundary),
                          build_cue(left, words.drop(split), boundary, ending)]
        return [first, ending]
      end

      right = cues[index + 1]
      raise InvalidEdit, 'Нет следующей реплики' unless right

      left_words = left.fetch('words')
      right_words = right.fetch('words')
      ending = right.fetch('end')
      if kind == 'caption-merge'
        if left_words.size + right_words.size > 6 || right['start'] - left['end'] > 0.65
          raise InvalidEdit, 'Объедините соседние короткие реплики без длинной паузы'
        end

        cues[index, 2] = [build_cue(left, left_words + right_words, first, ending)]
      else
        earliest = [first + 0.12, left_words.last.fetch('end') - 0.15].max
        latest = [ending - 0.12, right_words.first.fetch('start') + 0.15].min
        boundary = number(@data.fetch('boundary'), earliest, latest)
        left['end'] = boundary
        right['start'] = boundary
      end
      [first, ending]
    end

    def face_overlap(timeline)
      effect = indexed(timeline.fetch('effects'))
      target = effect
      if @data['layer']
        target = effect.fetch('layers', []).find { |layer| layer['id'] == @data['layer'] }
        raise InvalidEdit, 'Слой не найден' unless target
      end

      allowed = @data.fetch('allowed')
      raise InvalidEdit, 'Введите разрешение перекрытия' unless allowed == true || allowed == false

      allowed ? target['allow_face_overlap'] = true : target.delete('allow_face_overlap')
      [effect.fetch('start'), effect.fetch('end')]
    end

    def crop_coordinates
      left, top, right, bottom = tuple(@data.fetch('crop'), 4).map { |v| number(v, 0, 1) }
      raise InvalidEdit, 'Кроп должен занимать хотя бы 5% по каждой оси' if right - left < 0.04999 || bottom - top < 0.04999

      [left, top, right, bottom]
    end

    def source_crop(timeline)
      chunk = @data.fetch('chunk')
      unless chunk.is_a?(Integer) && chunk >= 0 && chunk * CHUNK_SECONDS < @duration
        raise InvalidEdit, 'Некорректный фрагмент кропа'
      end

      start = chunk * CHUNK_SECONDS
      ending = [@duration, start + CHUNK_SECONDS].min
      crops = timeline.fetch('source_crops', []).reject { |item| item['start'] == start }
      crop = crop_coordinates
      crops << {'start' => start, 'end' => ending, 'crop' => crop} unless crop == [0, 0, 1, 1]
      timeline['source_crops'] = crops.sort_by { |item| item['start'] }
      [start, ending]
    end

    def panel(effect)
      x, y, right, bottom = tuple(@data.fetch('box'), 4)
      number(x, -1080, 2160)
      number(y, -1920, 3840)
      number(right, -1080, 4320)
      number(bottom, -1920, 7680)
      number(right - x, 240, 2160)
      minimum = effect['variant'] == 'editorial' ? 173 + 44 * effect.fetch('lines', []).size : 180
      number(bottom - y, minimum, 3840)
      effect['box'] = [x, y, right, bottom]
      effect['title'] = text(@data.fetch('title'), 150)
    end

    def stage_layer(effect, kind)
      layer = effect.fetch('layers').find { |item| item['id'] == @data.fetch('layer') }
      raise InvalidEdit, 'Слой не найден' unless layer

      if kind == 'crop' && layer['kind'] == 'presenter'
        fit = @data.fetch('fit')
        raise InvalidEdit, 'Выберите режим вписывания' unless %w[contain cover].include?(fit)

        layer['crop'] = crop_coordinates
        layer['fit'] = fit
      elsif kind == 'layer' && %w[screen text].include?(layer['kind'])
        move_layer(layer)
      else
        raise InvalidEdit, 'Этот слой редактируется другим инструментом'
      end
    end

    def move_layer(layer)
      dx, dy = tuple(@data.fetch('offset'), 2).map { |v| number(v, -1920, 1920) }
      sx, sy = tuple(@data.fetch('scale'), 2).map { |v| number(v, 0.1, 5) }
      layer.fetch('keyframes').each do |frame|
        x, y, w, h = frame.fetch('box')
        frame['box'] = [x + dx, y + dy, number(w * sx, 1, 3240), number(h * sy, 1, 5760)]
      end
      return unless layer['kind'] == 'text'

      label = text(@data.fetch('title'), 150)
      raise InvalidEdit, 'Введите текст плашки' if label.empty?

      layer['text'] = label
    end
  end

  class PreviewProject
    attr_reader :source

    def initialize(options, cache)
      @source = File.expand_path(options.fetch(:input))
      @mask = File.expand_path(options.fetch(:mask))
      @config = options[:config] && File.expand_path(options[:config])
      @head_track = options[:'head-track'] && File.expand_path(options[:'head-track'])
      @file = File.expand_path(options.fetch(:project))
      @python = options.fetch(:python)
      @cache = cache
      @fps = options.fetch(:fps)
      @width = options.fetch(:width)
      @lock = Mutex.new
      @render_lock = Mutex.new
      @previews = {}
      @history = []
      @rendered = 0
      @duration = duration(@source)
      @frame_count = (@duration * @fps).round
      raise InvalidEdit, 'Исходник должен содержать хотя бы один кадр' if @frame_count < 1
      if duration(@mask) + 0.5 / @fps < @duration
        raise InvalidEdit, 'Маска короче исходника. Убедитесь, что файлы начинаются с одного кадра.'
      end

      @state = File.exist?(@file) ? read_json(@file) : first_state(options)
      raise InvalidEdit, 'Неподдерживаемый проект редактора' unless @state['version'] == 1

      validate(@state.fetch('timeline'))
      save(@state) unless File.exist?(@file)
    end

    def state_for_ui
      state, rendered, undo = @lock.synchronize { [@state, @rendered, !@history.empty?] }
      state.merge('panel_boxes' => panel_boxes(state.fetch('timeline')),
                  'duration' => @frame_count.fdiv(@fps), 'fps' => @fps, 'chunk_seconds' => CHUNK_SECONDS,
                  'profiles' => PROFILES, 'rendered' => rendered, 'undo_available' => undo, 'head_track' => !@head_track.nil?)
    end

    def sidecar(key)
      @lock.synchronize { @state.fetch(key) }
    end

    def edit(revision, data)
      @lock.synchronize do
        raise Conflict, 'Проект уже изменился. Обновите страницу.' unless revision == @state.fetch('revision')

        candidate = JSON.parse(JSON.generate(@state))
        interval = Edit.new(candidate, data, @duration).apply
        validate(candidate.fetch('timeline'))
        candidate['revision'] += 1
        save(candidate)
        @history.push({state: @state, interval: interval})
        @history.shift if @history.length > HISTORY_LIMIT
        @state = candidate
        {'revision' => @state['revision'], 'interval' => interval}
      end
    end

    def undo(revision)
      @lock.synchronize do
        raise Conflict, 'Проект уже изменился. Обновите страницу.' unless revision == @state.fetch('revision')

        entry = @history.last
        raise InvalidEdit, 'Нет правок для отмены в этом запуске' unless entry

        restored = entry.fetch(:state).merge('revision' => revision + 1)
        save(restored)
        @history.pop
        @state = restored
        {'revision' => restored['revision'], 'interval' => entry.fetch(:interval)}
      end
    end

    def preview(chunk, view = 'after')
      chunk_frames = @fps * CHUNK_SECONDS
      unless chunk.is_a?(Integer) && chunk >= 0 && chunk * chunk_frames < @frame_count
        raise InvalidEdit, 'Фрагмент за пределами ролика'
      end

      start = chunk * CHUNK_SECONDS
      count = [chunk_frames, @frame_count - chunk * chunk_frames].min
      ending = start + count.fdiv(@fps)
      state, previous = @lock.synchronize do
        latest = @history.reverse.find do |entry|
          left, right = entry.fetch(:interval)
          left < ending && right > start
        end
        [@state, latest && latest.fetch(:state)]
      end
      raise InvalidEdit, 'Неизвестный режим сравнения' unless %w[after before].include?(view)
      raise InvalidEdit, 'У этого окна пока нет прошлой версии' if view == 'before' && !previous

      variant = view == 'before' ? previous : state
      key = signature(variant, start, ending)
      @render_lock.synchronize do
        cached = @lock.synchronize { @previews[key] }
        preview = cached || render_window(variant, key, start, ending, count)
        preview.merge('cached' => !cached.nil?, 'revision' => state.fetch('revision'), 'has_before' => !previous.nil?)
      end
    end

    def preview_file(key, extension)
      @lock.synchronize do
        return unless @previews.key?(key)

        File.join(@cache, key, extension == 'mp4' ? 'preview.mp4' : 'check.json')
      end
    end

    private

    def read_json(path)
      JSON.parse(File.read(path, encoding: 'UTF-8'))
    end

    def first_state(options)
      path = options[:timeline]
      raise InvalidEdit, 'Нужен --timeline для нового проекта' unless path

      data = read_json(path)
      timeline = data.is_a?(Array) ? {'effects' => data} : data
      timeline['asset_root'] = File.expand_path(timeline.fetch('asset_root', '.'), File.dirname(File.expand_path(path)))
      captions = options[:captions] ? read_json(options[:captions]) : []
      {'version' => 1, 'revision' => 0, 'timeline' => timeline, 'captions' => captions}
    end

    def save(state)
      directory = File.dirname(@file)
      FileUtils.mkdir_p(directory)
      Dir.mktmpdir('.motiongate-', directory) do |tmp|
        path = File.join(tmp, 'project.json')
        File.open(path, 'wb', 0o600) { |file| file.write(JSON.generate(state) + "\n") }
        File.rename(path, @file)
      end
    end

    def duration(path)
      output, diagnostic, result = Open3.capture3('ffprobe', '-v', 'error', '-show_entries', 'format=duration',
                                                   '-of', 'default=noprint_wrappers=1:nokey=1', path)
      raise InvalidEdit, diagnostic.strip unless result.success?

      Float(output)
    end

    def panel_boxes(timeline)
      style = timeline.fetch('style', {})
      style = style.merge(read_json(@config)) if @config
      timeline.fetch('effects').each_with_index.each_with_object({}) do |(effect, i), boxes|
        next unless effect['type'] == 'panel'

        default = effect['variant'] == 'editorial' ? [64, 1048, 1016, 1370] : style.fetch('content_box', [96, 1080, 984, 1380])
        boxes[i] = effect.fetch('box', default)
      end
    end

    def renderer(timeline_path)
      command = [@python, File.join(__dir__, 'reference_motion.py'), '--input', @source, '--mask', @mask,
                 '--timeline', timeline_path, '--width', @width.to_s, '--fps', @fps.to_s]
      command.concat(['--config', @config]) if @config
      command.concat(['--head-track', @head_track]) if @head_track
      command
    end

    def validate(timeline)
      Dir.mktmpdir('validate-', @cache) do |dir|
        path = File.join(dir, 'timeline.json')
        File.write(path, JSON.generate(timeline))
        _, diagnostic, result = Open3.capture3(*renderer(path), '--validate-only')
        raise InvalidEdit, diagnostic.lines.last.to_s.strip unless result.success?
      end
    end

    def signature(state, start, ending)
      timeline = state.fetch('timeline')
      overlaps = ->(item) { item.fetch('start') < ending && item.fetch('end') > start }
      active = ->(items) { items.each_with_index.select { |item, _| overlaps.call(item) } }
      data = [start, timeline.reject { |key, _| %w[effects source_crops].include?(key) },
              timeline.fetch('source_crops', []).select(&overlaps), active.call(timeline.fetch('effects')),
              state.fetch('captions').select(&overlaps)]
      Digest::SHA256.hexdigest(JSON.generate(data))[0, 24]
    end

    def render_window(state, key, start, ending, count)
      dir = File.join(@cache, key)
      FileUtils.mkdir_p(dir)
      timer = Process.clock_gettime(Process::CLOCK_MONOTONIC)
      timeline, captions, media, report = %w[timeline.json captions.json preview.mp4 check.json].map { |f| File.join(dir, f) }
      File.write(timeline, JSON.generate(state.fetch('timeline')))
      File.write(captions, JSON.generate(state.fetch('captions')))
      _, diagnostic, result = Open3.capture3(*renderer(timeline), '--captions', captions, '--start', start.to_s,
                                              '--limit', count.fdiv(@fps).to_s, '--output', media, '--preview-check', report)
      unless result.success?
        warn diagnostic
        raise RenderFailure, 'Не удалось собрать фрагмент. Подробности в терминале.'
      end
      unless read_json(report).fetch('frames').length == count
        raise RenderFailure, 'Число кадров превью не совпадает с выбранным отрезком'
      end

      preview = {'start' => start, 'end' => ending, 'count' => count, 'key' => key,
                 'url' => "/media/#{key}.mp4", 'check' => "/media/#{key}.json",
                 'seconds' => (Process.clock_gettime(Process::CLOCK_MONOTONIC) - timer).round(2)}
      @lock.synchronize do
        @rendered += 1
        @previews[key] = preview
      end
      preview
    rescue StandardError
      FileUtils.rm_rf(dir)
      raise
    end
  end
end
