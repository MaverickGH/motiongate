# frozen_string_literal: true

require 'json'

module MotionGate
  class LegionPreset
    DEFAULTS = JSON.parse(File.read(File.expand_path('../presets/legion-reference-edit.json', __dir__))).freeze
    BRAND_OPTIONS = JSON.parse(File.read(File.expand_path('../presets/legion-brand.json', __dir__))).freeze

    def self.brand(value)
      unless value.is_a?(Hash) && value.keys.sort == BRAND_OPTIONS.keys.sort &&
             BRAND_OPTIONS.all? { |key, choices| choices.key?(value[key]) }
        raise InvalidEdit, 'Выберите фон и логотип из каталога Легиона'
      end
      value.dup
    end

    REFERENCE_LIMIT = 180
    MAX_ONSETS = 120
    SAMPLE_RATE = 24_000
    SOUNDS = {
      'impact' => ['Удар на склейке', 0.255, -19],
      'swish' => ['Проход на склейке', 0.193, -22],
      'tick' => ['Щелчок на склейке', 0.092, -21]
    }.freeze

    attr_reader :brand, :opening_hold, :opening_min, :shot_min

    def initialize(data, fps)
      @fps = fps
      @brand = self.class.brand(data.fetch('legion_brand', DEFAULTS.fetch('legion_brand')))
      @opening_hold = setting(data, 'opening_hold', 0.5, 8)
      @opening_min = setting(data, 'opening_min', 0.45, 3.5)
      @shot_min = setting(data, 'shot_min', 0.35, 3.5)
      @beats = data.fetch('beats', [])
      unless @beats.is_a?(Array) && @beats.length <= MAX_ONSETS &&
             @beats.all? { |at| at.is_a?(Numeric) && at.finite? && at.between?(0, REFERENCE_LIMIT) }
        raise InvalidEdit, 'Неверные отметки звука референса'
      end
      @sfx = toggle(data, 'sound')
      @transitions = toggle(data, 'transitions')
      @caps = toggle(data, 'large_caps')
    end

    def paced?(frame, others, total)
      return false if frame < (opening_hold*@fps).ceil

      gap = spacing(frame)
      total-frame >= (@shot_min*@fps).ceil && others.all? do |other|
        (other-frame).abs >= (other.zero? ? gap : [gap, spacing(other)].max)
      end
    end

    def pace_events(events, frames)
      early = {}
      events.sort_by { |event| event['start'] }.select do |event|
        at = event['start']
        next true unless %w[zoom dip-dark dip-light].include?(event['kind']) && at < DEFAULTS.fetch('opening_window')
        next false if at < opening_hold

        nearest = frames.min_by { |frame| (frame.fdiv(@fps)-at).abs }
        next false unless nearest && (nearest.fdiv(@fps)-at).abs <= 0.23 && !early.key?(nearest)

        early[nearest] = true
      end
    end

    def accents(frames, cuts, effects, total)
      frames.each_with_index.map do |frame, index|
        at = frame.fdiv(@fps)
        near = effects.select { |e| effect_near?(e, at) }
        has_transition = near.any? { |e| %w[transition dip-dark dip-light].include?(e['kind'] || e['type']) }
        # Space out graphic transitions while leaving stronger direct cuts audible.
        transition = @transitions && index.modulo(3).zero? && !has_transition && !near.any? { |e| %w[zoom focus].include?(e['kind'] || e['type']) }
        variant = index.modulo(6).zero? ? 'wipe' : 'dip-dark'
        radius = [(@fps*0.08).ceil, 1].max
        left = [frame-radius, (opening_hold*@fps).ceil].max
        right = [frame+radius, total].min
        transition &&= right-left >= (@fps*0.10).ceil
        beat = @beats.any? { |source| (source-cuts.fetch(frame)).abs <= 0.15 }
        sound = if @sfx
                  accent_sound(index, beat, transition || has_transition)
                end
        next unless transition || sound

        {'frame' => frame, 'sound' => sound, 'transition' => transition ? variant : nil,
         'start' => left.fdiv(@fps), 'end' => right.fdiv(@fps)}
      end.compact
    end

    def caption_change?(timeline)
      @caps && DEFAULTS.fetch('caption_look').any? { |key, value| timeline.fetch('caption_look', {})[key] != value }
    end

    def self.apply_caps(timeline)
      timeline['caption_look'] = timeline.fetch('caption_look', {}).merge(DEFAULTS.fetch('caption_look'))
    end

    def self.wave(kind)
      _, duration, = SOUNDS.fetch(kind)
      random = Random.new(94)
      count = (duration*SAMPLE_RATE).round
      previous = 0.0
      pcm = Array.new(count) do |index|
        t = index.fdiv(SAMPLE_RATE)
        p = index.fdiv(count)
        raw = random.rand*2-1
        noise = (previous+raw)*0.5
        previous = raw
        fade = [t/0.004, 1].min*(1-p)**2
        sample = case kind
                 when 'impact'
                   0.75*Math.sin(2*Math::PI*(48*t+3.1*(1-Math.exp(-20*t))))*Math.exp(-9*t) + 0.16*noise*Math.exp(-32*t)
                 when 'swish'
                   (0.53*noise+0.32*Math.sin(2*Math::PI*(175*t+2150*t*t)))*Math.sin(Math::PI*p)
                 else
                   (0.53*Math.sin(2*Math::PI*1080*t)+0.22*noise)*Math.exp(-55*t)
                 end
        (sample*fade*32_767).round
      end.pack('s<*')
      header = ['RIFF', 36+pcm.bytesize, 'WAVE', 'fmt ', 16, 1, 1, SAMPLE_RATE,
                SAMPLE_RATE*2, 2, 16, 'data', pcm.bytesize].pack('a4Va4a4VvvVVvva4V')
      header+pcm
    end

    private

    def accent_sound(index, beat, transition)
      return 'impact' if index.zero?
      return 'swish' if transition
      return 'impact' if beat && index.even?

      'tick'
    end

    def spacing(frame)
      seconds = frame < DEFAULTS.fetch('opening_window')*@fps ? [opening_min, shot_min].max : shot_min
      (seconds*@fps).ceil
    end

    def effect_near?(effect, at)
      effect.fetch('start')-0.18 <= at && at <= effect.fetch('end')+0.18
    end

    def setting(data, key, min, max)
      value = data.fetch(key, DEFAULTS.fetch(key))
      return value if value.is_a?(Numeric) && value.finite? && value.between?(min,max)

      raise InvalidEdit, 'Проверьте длительность планов в пресете Легиона'
    end

    def toggle(data, key)
      value = data.fetch(key, true)
      return value if value == true || value == false

      raise InvalidEdit, 'Проверьте параметры пресета Легиона'
    end
  end
end
