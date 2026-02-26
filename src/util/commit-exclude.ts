// Copyright 2023 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//      http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import {Commit} from '../commit';
import {ReleaserConfig, ROOT_PROJECT_PATH} from '../manifest';
import {normalizePaths} from './commit-utils';

export type CommitExcludeConfig = Pick<ReleaserConfig, 'excludePaths'>;

// Pre-computed data for a single package path's exclusion rules.
interface ExcludeData {
  // null means ROOT_PROJECT_PATH (matches all files)
  packagePrefix: string | null;
  // null entries mean ROOT_PROJECT_PATH (excludes all files in the package)
  excludePrefixes: (string | null)[];
}

export class CommitExclude {
  // Pre-computed prefix strings to avoid repeated string concatenation in the
  // hot path (called once per commit per configured path).
  private excludeData: Record<string, ExcludeData> = {};

  constructor(config: Record<string, CommitExcludeConfig>) {
    Object.entries(config).forEach(([path, releaseConfig]) => {
      if (releaseConfig.excludePaths) {
        const normalized = normalizePaths(releaseConfig.excludePaths);
        this.excludeData[path] = {
          packagePrefix:
            path === ROOT_PROJECT_PATH ? null : `${path}/`,
          excludePrefixes: normalized.map(p =>
            p === ROOT_PROJECT_PATH ? null : `${p}/`
          ),
        };
      }
    });
  }

  excludeCommits<T extends Commit>(
    commitsPerPath: Record<string, T[]>
  ): Record<string, T[]> {
    const filteredCommitsPerPath: Record<string, T[]> = {};
    Object.entries(commitsPerPath).forEach(([path, commits]) => {
      if (this.excludeData[path]) {
        const {packagePrefix, excludePrefixes} = this.excludeData[path];
        commits = commits.filter(commit =>
          this.shouldInclude(commit, packagePrefix, excludePrefixes)
        );
      }
      filteredCommitsPerPath[path] = commits;
    });
    return filteredCommitsPerPath;
  }

  // Single-pass check: include the commit if at least one file that belongs to
  // this package path is NOT covered by any of the exclude prefixes.
  // A commit with no relevant files is excluded (vacuously all relevant files
  // are excluded).
  private shouldInclude(
    commit: Commit,
    packagePrefix: string | null,
    excludePrefixes: (string | null)[]
  ): boolean {
    if (!commit.files) return true;
    let hasRelevantFile = false;
    for (const file of commit.files) {
      // Skip files that don't belong to this package path.
      if (packagePrefix !== null && !file.startsWith(packagePrefix)) continue;
      hasRelevantFile = true;
      // If no exclude prefix covers this file, the commit must be included.
      const excluded = excludePrefixes.some(
        prefix => prefix === null || file.startsWith(prefix)
      );
      if (!excluded) return true;
    }
    return !hasRelevantFile;
  }
}
