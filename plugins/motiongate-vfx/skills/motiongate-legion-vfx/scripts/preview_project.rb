# frozen_string_literal: true

require 'digest'
require 'fileutils'
require 'json'
require 'open3'
require 'tmpdir'
require_relative 'preview_assets'
require_relative 'preview_look'
require_relative 'preview_timeline'
require_relative 'preview_export'
require_relative 'preview_sequence'
require_relative 'project_store'
require_relative 'project_archive'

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
      if kind == 'graphics-font'
        target = @data.key?('index') ? indexed(timeline.fetch('effects')) : timeline
        font = @data.fetch('font')
        unless font.nil? || PreviewLook::TYPEFACES.key?(font)
          raise InvalidEdit, 'Выберите шрифт из каталога'
        end
        font.nil? ? target.delete('text_font') : target['text_font'] = font
        return target.equal?(timeline) ? [0, @duration] : target.values_at('start', 'end')
      end
      if kind == 'legion-brand'
        timeline['legion_brand'] = LegionPreset.brand(@data.fetch('legion_brand'))
        return [0, @duration]
      end
      if kind == 'project-grade-all'
        timeline.merge!(PreviewLook.look('color_grade' => @data.fetch('color_grade')))
        looks = @state.fetch('clip_looks', {})
        looks.each_value { |look| look.delete('color_grade') }
        looks.delete_if { |_, look| look.empty? }
        return [0, @duration]
      end
      if kind == 'project-look'
        timeline.merge!(PreviewLook.look(@data.fetch('look')))
        return [0, @duration]
      end
      if kind == 'caption-position'
        cue = indexed(@state.fetch('captions'))
        cue['bottom'] = number(@data.fetch('bottom'), 240, 1920)
        return cue.values_at('start','end')
      end
      return caption if kind == 'caption'
      return change_cue(kind) if %w[caption-split caption-merge caption-boundary].include?(kind)
      return face_overlap(timeline) if kind == 'face-overlap'
      return source_crop(timeline) if kind == 'source-crop'
      return source_audio(timeline) if kind == 'source-audio'
      if TimelineEdit::KINDS.include?(kind)
        return TimelineEdit.new(timeline.fetch('effects'), @data, @duration).apply
      end

      effect = indexed(timeline.fetch('effects'))
      if kind == 'showcase-phones' && effect.values_at('type', 'variant') == ['browser', 'phone-showcase']
        showcase_phones(effect)
      elsif kind == 'showcase-address' && effect.values_at('type', 'variant') == ['cta', 'address-hold']
        return showcase_address(effect)
      elsif kind == 'metric-content' && effect.values_at('type', 'variant') == ['metrics', 'editorial-stat']
        metric_content(effect)
      elsif kind == 'graphic-item' && %w[signal-flow icon-strip].include?(effect['variant'])
        graphic_item(effect)
      elsif kind == 'diagram-edges' && effect['variant'] == 'signal-flow'
        diagram_edges(effect)
      elsif kind == 'panel' && effect['type'] == 'panel'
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

    def source_audio(timeline)
      mute = @data.fetch('mute')
      raise InvalidEdit, 'Некорректный переключатель звука' unless [true, false].include?(mute)

      timeline['source_audio'] = {'gain_db' => number(@data.fetch('gain_db'), -36, 12), 'mute' => mute}
      [0, @duration]
    end

    def panel(effect)
      x, y, right, bottom = tuple(@data.fetch('box'), 4)
      number(x, -1080, 2160)
      number(y, -1920, 3840)
      number(right, -1080, 4320)
      number(bottom, -1920, 7680)
      number(right - x, 240, 2160)
      minimum = case effect['variant']
                when 'editorial' then 173 + 44 * effect.fetch('lines', []).size
                when 'icon-strip' then 178
                else 180
                end
      number(bottom - y, minimum, 3840)
      effect['box'] = [x, y, right, bottom]
      effect['title'] = text(@data.fetch('title'), 150)
    end

    def metric_content(effect)
      title = text(@data.fetch('title'), 60)
      source = text(@data.fetch('source_label'), 70)
      raise InvalidEdit, 'Введите заголовок и источник показателя' if title.empty? || source.empty?

      theme, approximate = @data.values_at('theme','approximate')
      unless %w[graphite paper].include?(theme) && [true,false].include?(approximate)
        raise InvalidEdit, 'Проверьте тему и точность показателя'
      end

      value = number(@data.fetch('value'), -1_000_000_000, 1_000_000_000).round(3)
      unit = text(@data.fetch('unit'), 24)
      effect.merge!('title' => title, 'source_label' => source, 'theme' => theme,
                    'items' => [{'value' => value, 'unit' => unit, 'approximate' => approximate}])
    end

    def showcase_phones(effect)
      screens = effect.fetch('screens')
      changes = tuple(@data.fetch('screens'), screens.length)
      raise InvalidEdit, 'Неверный список телефонов' unless changes.all? { |row| row.is_a?(Hash) }

      order = changes.map { |row| row.fetch('screen') }
      unless order.all? { |index| index.is_a?(Integer) } && order.sort == (0...screens.length).to_a
        raise InvalidEdit, 'Каждый экран должен появляться в списке один раз'
      end

      title = text(@data.fetch('title'), 100)
      lineup = changes.each_with_index.map do |row, slot|
        label = text(row.fetch('label'), 44)
        raise InvalidEdit, 'Введите подпись для каждого телефона' if label.empty?

        screen = screens.fetch(row.fetch('screen')).merge('label' => label)
        if row.key?('image')
          image = row.fetch('image')
          unless image.is_a?(String) && TimelineEdit::SCREEN_ASSET.match?(image)
            raise InvalidEdit, 'Загрузите новый снимок экрана'
          end

          screen['image'] = image
          screen.delete('crop')
        end
        # Timing belongs to the entrance slot. Keep the capture, crop and icon together.
        if screens[slot].key?('at')
          screen['at'] = screens[slot].fetch('at')
        else
          screen.delete('at')
        end
        screen
      end
      effect.merge!('title' => title, 'screens' => lineup)
    end

    def showcase_address(effect)
      url = text(@data.fetch('url'), 120)
      raise InvalidEdit, 'Введите адрес сайта без пробелов' if url.empty? || url.match?(/[[:space:]]/)

      subtitle = text(@data.fetch('subtitle'), 100)
      start = number(@data.fetch('start'), 0, effect.fetch('end'))
      hold = effect.fetch('end') - start - effect.fetch('intro_seconds', 0.28)
      raise InvalidEdit, 'Оставьте адрес на экране минимум на 2 секунды' if hold < 2 - 1e-6

      previous = effect.fetch('start')
      effect.merge!('url' => url, 'subtitle' => subtitle, 'start' => start)
      [[previous, start].min, effect.fetch('end')]
    end

    def graphic_item(effect)
      diagram = effect['variant'] == 'signal-flow'
      collection = effect.fetch(diagram ? 'nodes' : 'items')
      slot = @data.fetch('item')
      unless slot.is_a?(Integer) && slot.between?(0, collection.length-1)
        raise InvalidEdit, 'Графический элемент не найден'
      end

      box = tuple(@data.fetch('box'), 4).each_with_index.map { |value, i| number(value, 0, i.odd? ? 1920 : 1080) }
      label = text(@data.fetch('title'), 150)
      raise InvalidEdit, 'Введите подпись' if label.empty?

      item = collection.fetch(slot)
      item.merge!('label' => label, 'box' => box,
                  'at' => number(@data.fetch('at'), effect.fetch('start'), effect.fetch('end')))
      {'detail' => 100, 'icon' => 24, 'image' => 255, 'origin' => 24, 'source' => 1000}.each do |field, limit|
        value = text(@data.fetch(field, ''), limit)
        value.empty? ? item.delete(field) : item[field] = value
      end
      unless item['image']
        item.delete('origin')
        item.delete('source')
      end
    end

    def diagram_edges(effect)
      rows = @data.fetch('edges')
      unless rows.is_a?(Array) && rows.length <= 24 && rows.all? { |row| row.is_a?(Hash) }
        raise InvalidEdit, 'Можно указать до 24 связей'
      end

      original = effect.fetch('edges', [])
      size = effect.fetch('nodes').length
      effect['edges'] = rows.map do |row|
        previous = row['edge']
        edge = previous.is_a?(Integer) && previous.between?(0, original.length-1) ? original.fetch(previous).dup : {}
        from, to = row.values_at('from', 'to')
        unless [from, to].all? { |slot| slot.is_a?(Integer) && slot.between?(0, size-1) }
          raise InvalidEdit, 'Выберите блоки для связи'
        end
        edge.merge('from' => from, 'to' => to, 'label' => text(row.fetch('label', ''), 70),
                   'at' => number(row.fetch('at'), effect.fetch('start'), effect.fetch('end')),
                   'seconds' => number(row.fetch('seconds'), 0.01, effect.fetch('end')-effect.fetch('start')))
      end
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

    INPUT_OPTIONS = {'source' => :input, 'mask' => :mask, 'config' => :config,
                     'head_track' => :'head-track', 'original_timeline' => :timeline,
                     'original_captions' => :captions}.freeze

    def initialize(options, cache)
      @file = File.expand_path(options.fetch(:project))
      @store = ProjectStore.new(@file)
      stored, @recovered = @store.load
      saved_inputs = stored && stored['inputs'] || {}
      inputs = INPUT_OPTIONS.each_with_object({}) do |(key, option), values|
        if saved_inputs[key]
          values[key] = @store.resolve(saved_inputs[key])
        elsif options[option]
          values[key] = File.expand_path(options[option])
        end
      end
      @source, @mask, @config, @head_track = inputs.values_at('source','mask','config','head_track')
      unless @source && @mask
        raise InvalidEdit, 'Для нового проекта или старого JSON укажите --input и --mask'
      end
      if saved_inputs['fps'] && options[:fps] && saved_inputs['fps'] != options[:fps]
        raise InvalidEdit, 'Частота этого проекта сохранена. Запустите без --fps.'
      end
      @fps = saved_inputs['fps'] || options[:fps] || 30
      raise InvalidEdit, 'Частота проекта должна быть от 1 до 60 FPS' unless @fps.is_a?(Integer) && @fps.between?(1,60)

      @python = options.fetch(:python)
      @graphic_assets = PreviewAssets.new(@python)
      @cache = cache
      @width = options.fetch(:width)
      @lock = Mutex.new
      @render_lock = Mutex.new
      @previews = {}
      @history = []
      @future = []
      @rendered = 0
      @duration = duration(@source)
      @frame_count = (@duration * @fps).round
      @export = PreviewExport.new(@cache)
      @archive = PreviewExport.new(@cache, category: 'project', filename: 'motiongate-project.zip')
      @sequence = PreviewSequence.new(source: @source, mask: @mask, frames: @frame_count, fps: @fps,
                                      cache: @cache, project_file: @file)
      raise InvalidEdit, 'Исходник должен содержать хотя бы один кадр' if @frame_count < 1
      if duration(@mask) + 0.5 / @fps < @duration
        raise InvalidEdit, 'Маска короче исходника. Убедитесь, что файлы начинаются с одного кадра.'
      end

      @state = stored ? @store.runtime_state(stored) : first_state(options)
      @state['inputs'] = inputs.merge('fps' => @fps)
      validate(@state)
      if @recovered
        @state['revision'] = @store.next_revision(@state.fetch('revision'))
      end
      @store.save(@state, expected: stored&.fetch('revision')) if !stored || @recovered || !stored['inputs'] || @store.checkpoints.empty?
    end

    def state_for_ui
      state, rendered, undo, can_redo = @lock.synchronize { [@state, @rendered, !@history.empty?, !@future.empty?] }
      state.merge('name' => File.basename(@file, '.json'),
                  'look_defaults' => look_defaults(state.fetch('timeline')),
                  'panel_boxes' => panel_boxes(state.fetch('timeline')),
                  'duration' => @sequence.seconds(@sequence.frame_count(state)), 'fps' => @fps, 'chunk_seconds' => CHUNK_SECONDS,
                  'profiles' => PROFILES, 'legion_reference_preset' => LegionPreset::DEFAULTS, 'legion_brand_options' => LegionPreset::BRAND_OPTIONS, 'typefaces' => PreviewLook::FONT_CHOICES, 'rendered' => rendered, 'undo_available' => undo, 'redo_available' => can_redo, 'head_track' => !@head_track.nil? && !@sequence.active?(state),
                  'media' => @sequence.view(state), 'sequence_active' => @sequence.active?(state),
                  'image_generation' => @graphic_assets.generation_available?,
                  'recovered' => @recovered, 'checkpoints' => @store.checkpoints)
    end

    def match_color(revision, color, clip = nil)
      state = @lock.synchronize do
        raise Conflict, 'Проект уже изменился. Обновите страницу.' unless revision == @state.fetch('revision')

        @state
      end
      file = @sequence.conform(state, 270).first
      if !@sequence.active?(state)
        raw, _, status = Open3.capture3('ffprobe','-v','error','-select_streams','V:0',
                                          '-show_entries','stream=width,height','-of','json',file)
        raise RenderFailure, 'Не удалось прочитать кадр проекта' unless status.success?

        stream = JSON.parse(raw).fetch('streams').first
        width,height = stream.values_at('width','height')
      else
        width,height = [270,480]
      end
      first, last = clip ? @sequence.clip_interval(state, clip) : [0, @sequence.seconds(@sequence.frame_count(state))]
      seconds = [120, last-first].min
      raw, diagnostic, status = Open3.capture3(@python, File.join(__dir__, 'reference_look.py'),
                                                file, '', width.to_s, height.to_s, seconds.to_s, 'color', first.to_s)
      raise RenderFailure, "Не удалось измерить цвет проекта: #{diagnostic}" unless status.success?

      {'revision' => revision, 'grade' => PreviewLook.match(color, JSON.parse(raw).fetch('color'))}
    end

    def reference_plan(revision, data)
      @lock.synchronize do
        raise Conflict, 'Проект уже изменился. Обновите страницу.' unless revision == @state.fetch('revision')

        @sequence.reference_plan(@state, data).merge('revision' => revision)
      end
    end

    def audio_analysis(revision)
      state = @lock.synchronize do
        raise Conflict, 'Проект уже изменился. Обновите страницу.' unless revision == @state.fetch('revision')

        @state
      end
      @sequence.audio_analysis(state).merge('revision' => revision)
    end

    def sidecar(key)
      @lock.synchronize { key == 'timeline' ? render_timeline(@state) : @state.fetch(key) }
    end

    def edit(revision, data)
      @lock.synchronize do
        raise Conflict, 'Проект уже изменился. Обновите страницу.' unless revision == @state.fetch('revision')

        candidate = JSON.parse(JSON.generate(@state))
        duration = @sequence.active?(@state) ? @sequence.seconds(@sequence.frame_count(@state)) : @duration
        case data['kind']
        when 'clip-brand'
          interval = @sequence.edit_brand(candidate, data)
        when 'clip-look'
          interval = @sequence.clip_interval(candidate, data.fetch('clip'))
          PreviewLook.edit_clip(candidate, data)
        when 'look-preset-save', 'look-preset-delete'
          PreviewLook.edit_presets(candidate, data)
          interval = [0, 0]
        when *PreviewSequence::KINDS
          interval = @sequence.edit(candidate, data)
        else
          interval = Edit.new(candidate, data, duration).apply
          @sequence.keep_caption_edits(candidate, interval) if data['kind'].to_s.start_with?('caption')
        end
        validate(candidate)
        candidate['revision'] = @store.next_revision(@state.fetch('revision'))
        save(candidate)
        @history.push({state: @state, interval: interval})
        @history.shift if @history.length > HISTORY_LIMIT
        @future.clear
        @state = candidate
        {'revision' => @state['revision'], 'interval' => interval}
      end
    end

    def upload_media(extension, &read)
      @sequence.upload(extension, &read)
    end

    FOCUS_FORMATS = {'.png'=>'image/png', '.webp'=>'image/webp', '.jpg'=>'image/jpeg', '.jpeg'=>'image/jpeg'}.freeze

    def focus_source(index, slot)
      timeline = @lock.synchronize { @state.fetch('timeline') }
      effect = timeline.fetch('effects')[index]
      return unless effect && effect['type'] == 'browser' && !effect['variant']

      shots = effect['shots'] || []
      shot = shots[slot]
      return unless shot && (shot['transition'] == 'focus' || shots[slot+1]&.fetch('transition', nil) == 'focus')

      root = File.realpath(timeline.fetch('asset_root'))
      path = File.realpath(File.expand_path(shot.fetch('image'), root))
      mime = FOCUS_FORMATS[File.extname(path).downcase]
      [path,mime] if mime && path.start_with?(root+File::SEPARATOR) && File.file?(path)
    rescue Errno::ENOENT, Errno::EACCES
      nil
    end

    def source_for_ui
      state = @lock.synchronize { @state }
      @sequence.conform(state, @width).first
    end

    def upload_vfx_image(revision, data)
      root = @lock.synchronize do
        raise Conflict, 'Проект уже изменился. Обновите страницу.' unless revision == @state.fetch('revision')

        @state.fetch('timeline').fetch('asset_root')
      end
      bytes, = @graphic_assets.upload(data)
      path, = @graphic_assets.store(root, bytes)
      {'image' => path}
    end

    def attach_graphic(revision, data, generate: false)
      draft = data.fetch('edit')
      unless draft.is_a?(Hash) && draft['kind'] == 'graphic-item'
        raise InvalidEdit, 'Выберите блок схемы или иконку'
      end

      root = @lock.synchronize do
        raise Conflict, 'Проект уже изменился. Обновите страницу.' unless revision == @state.fetch('revision')

        candidate = JSON.parse(JSON.generate(@state))
        Edit.new(candidate, draft, @sequence.seconds(@sequence.frame_count(candidate))).apply
        @state.fetch('timeline').fetch('asset_root')
      end
      bytes, origin, source = generate ? @graphic_assets.generate(data) : @graphic_assets.upload(data)
      relative, file = @graphic_assets.store(root, bytes)
      committed = false
      result = edit(revision, draft.merge('image' => relative, 'origin' => origin, 'source' => source))
      committed = true
      result
    ensure
      FileUtils.rm_f(file) if file && !committed
    end

    def undo(revision)
      restore(revision, @history, @future, 'Нет правок для отмены')
    end

    def redo(revision)
      restore(revision, @future, @history, 'Нет правок для повтора')
    end

    def export(revision, options)
      width = options.fetch('width', 1080)
      raise InvalidEdit, 'Выберите разрешение 540p или 1080p' unless [540, 1080].include?(width)

      state = @lock.synchronize do
        raise Conflict, 'Проект уже изменился. Обновите страницу.' unless revision == @state.fetch('revision')

        @state
      end
      frames = @sequence.frame_count(state)
      start, ending = options.values_at('start', 'end')
      start = 0 if start.nil?
      ending = frames.fdiv(@fps) if ending.nil?
      unless [start, ending].all? { |value| value.is_a?(Numeric) && value.finite? }
        raise InvalidEdit, 'Укажите начало и конец экспорта'
      end
      first, last = [start, ending].map { |value| (value * @fps).round }
      unless 0 <= first && first < last && last <= frames
        raise InvalidEdit, 'Диапазон экспорта должен оставаться внутри ролика'
      end

      settings = {'width' => width, 'first' => first, 'count' => last-first}
      @export.start(state.merge('timeline' => render_timeline(state)), settings) do |timeline, captions, file|
        command_for(state, timeline, width) + ['--start', first.fdiv(@fps).to_s, '--limit', (last-first).fdiv(@fps).to_s,
                                               '--progress', '--captions', captions, '--output', file]
      end
    end

    def archive(revision)
      state = @lock.synchronize do
        raise Conflict, 'Проект уже изменился. Обновите страницу.' unless revision == @state.fetch('revision')

        @state
      end
      plan = ProjectArchive.new(state, @sequence).plan
      @archive.start(state, {'count' => 100}) do |_timeline, _captions, file|
        manifest = File.join(File.dirname(file), 'pack-plan.json')
        File.write(manifest, JSON.generate(plan))
        [@python, File.join(__dir__, 'pack_project.py'), manifest, file]
      end
    end

    def archive_status(key)
      @archive.status(key)
    end

    def archive_file(key)
      @archive.file(key)
    end

    def recover(revision, checkpoint)
      @lock.synchronize do
        raise Conflict, 'Проект уже изменился. Обновите страницу.' unless revision == @state.fetch('revision')

        candidate = @store.runtime_state(@store.checkpoint(checkpoint))
        candidate['inputs'] = @state.fetch('inputs')
        validate(candidate)
        candidate['revision'] = @store.next_revision(@state.fetch('revision'))
        interval = [0, @sequence.seconds([@sequence.frame_count(@state), @sequence.frame_count(candidate)].max)]
        save(candidate)
        @history.push({state: @state, interval: interval})
        @history.shift if @history.length > HISTORY_LIMIT
        @future.clear
        @state = candidate
        {'revision' => @state.fetch('revision'), 'interval' => interval}
      end
    end

    def export_status(key)
      @export.status(key)
    end

    def export_file(key)
      @export.file(key)
    end

    def close
      @export.close
      @archive.close
    end

    def preview(chunk, view = 'after')
      chunk_frames = @fps * CHUNK_SECONDS
      state, previous, count = @lock.synchronize do
        frames = @sequence.frame_count(@state)
        unless chunk.is_a?(Integer) && chunk >= 0 && chunk * chunk_frames < frames
          raise InvalidEdit, 'Фрагмент за пределами ролика'
        end

        first = chunk * chunk_frames
        length = [chunk_frames, frames-first].min
        start, ending = @sequence.seconds(first), @sequence.seconds(first+length)
        latest = @history.reverse.find do |entry|
          left, right = entry.fetch(:interval)
          left < ending && right > start
        end
        before = latest && latest.fetch(:state)
        before = nil if before && @sequence.frame_count(before) < first+length
        [@state, before, length]
      end
      start = chunk * CHUNK_SECONDS
      ending = start + count.fdiv(@fps)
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

    def restore(revision, from, to, message)
      @lock.synchronize do
        raise Conflict, 'Проект уже изменился. Обновите страницу.' unless revision == @state.fetch('revision')

        entry = from.last
        raise InvalidEdit, message unless entry

        interval = entry.fetch(:interval)
        restored = entry.fetch(:state).merge('revision' => @store.next_revision(revision))
        save(restored)
        from.pop
        to.push({state: @state, interval: interval})
        @state = restored
        {'revision' => restored.fetch('revision'), 'interval' => interval}
      end
    end

    def read_json(path)
      JSON.parse(File.read(path, encoding: 'UTF-8'))
    end

    def first_state(options)
      path = options[:timeline]
      data = path ? read_json(path) : {'schema_version' => 2, 'effects' => []}
      timeline = data.is_a?(Array) ? {'effects' => data} : data
      base = File.dirname(path ? File.expand_path(path) : @file)
      timeline['asset_root'] = File.expand_path(timeline.fetch('asset_root', path ? '.' : 'assets'), base)
      captions = options[:captions] ? read_json(options[:captions]) : []
      {'version' => 1, 'revision' => 0, 'timeline' => timeline, 'captions' => captions}
    end

    def save(state)
      @store.save(state, expected: @state.fetch('revision'))
    end

    def duration(path)
      output, diagnostic, result = Open3.capture3('ffprobe', '-v', 'error', '-show_entries', 'format=duration',
                                                   '-of', 'default=noprint_wrappers=1:nokey=1', path)
      raise InvalidEdit, diagnostic.strip unless result.success?

      Float(output)
    end

    def look_defaults(timeline)
      style = timeline.fetch('style', {})
      preset = @config ? read_json(@config) : {}
      %w[captions fonts].to_h { |key| [key, style.fetch(key, {}).merge(preset.fetch(key, {}))] }
    end

    def panel_boxes(timeline)
      style = timeline.fetch('style', {})
      style = style.merge(read_json(@config)) if @config
      timeline.fetch('effects').each_with_index.each_with_object({}) do |(effect, i), boxes|
        next unless effect['type'] == 'panel'

        default = case effect['variant']
                  when 'editorial' then [64, 1048, 1016, 1370]
                  when 'icon-strip' then [76, 1100, 1004, 1340]
                  else style.fetch('content_box', [96, 1080, 984, 1380])
                  end
        boxes[i] = effect.fetch('box', default)
      end
    end

    def renderer(timeline_path, width: @width, source: @source, mask: @mask, track: @head_track)
      command = [@python, File.join(__dir__, 'reference_motion.py'), '--input', source, '--mask', mask,
                 '--timeline', timeline_path, '--width', width.to_s, '--fps', @fps.to_s]
      command.concat(['--config', @config]) if @config
      command.concat(['--head-track', track]) if track
      command
    end

    def command_for(state, timeline, width)
      source, mask = @sequence.conform(state, width)
      active = @sequence.active?(state)
      command = renderer(timeline, width: width, source: source, mask: mask, track: active ? nil : @head_track)
      command << '--ignore-source-audio' if active
      command
    end

    def render_timeline(state)
      timeline = state.fetch('timeline').dup
      looks = @sequence.look_ranges(state)
      timeline['clip_looks'] = looks unless looks.empty?
      brands = @sequence.brand_ranges(state)
      timeline['clip_brands'] = brands unless brands.empty?
      timeline
    end

    def validate(state)
      Dir.mktmpdir('validate-', @cache) do |dir|
        path = File.join(dir, 'timeline.json')
        File.write(path, JSON.generate(render_timeline(state)))
        active = @sequence.active?(state)
        command = renderer(path, track: active ? nil : @head_track)
        command.concat(['--validate-duration', @sequence.seconds(@sequence.frame_count(state)).to_s]) if active
        _, diagnostic, result = Open3.capture3(*command, '--validate-only')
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
      data << @sequence.look_ranges(state).select(&overlaps)
      data << @sequence.brand_ranges(state).select(&overlaps)
      data << state['sequence'] if @sequence.active?(state)
      Digest::SHA256.hexdigest(JSON.generate(data))[0, 24]
    end

    def render_window(state, key, start, ending, count)
      dir = File.join(@cache, key)
      FileUtils.mkdir_p(dir)
      timer = Process.clock_gettime(Process::CLOCK_MONOTONIC)
      timeline, captions, media, report = %w[timeline.json captions.json preview.mp4 check.json].map { |f| File.join(dir, f) }
      File.write(timeline, JSON.generate(render_timeline(state)))
      File.write(captions, JSON.generate(state.fetch('captions')))
      _, diagnostic, result = Open3.capture3(*command_for(state, timeline, @width), '--captions', captions, '--start', start.to_s,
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
